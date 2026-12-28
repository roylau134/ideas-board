import { spawn } from 'node:child_process';
import fs from 'node:fs';
import type { Card } from '../src/types.js';
import { resolveAgentArgs, StreamProgressParser, truncateLog } from './progress.js';
import { store } from './store.js';

const pendingTimers = new Map<string, NodeJS.Timeout>();
const runningCards = new Set<string>();
const FLUSH_INTERVAL_MS = 120;

function buildPrompt(card: Card, repoPrompt: string): string {
  const commentsText = card.comments
    .map((c) => `[${c.author.toUpperCase()} @ ${c.createdAt}]: ${c.text}`)
    .join('\n');

  return [
    repoPrompt ? `Repository Context:\n${repoPrompt}\n` : '',
    `Task Title: ${card.title}`,
    card.description ? `Task Description:\n${card.description}` : '',
    commentsText ? `Comment History:\n${commentsText}` : '',
    card.column === 'request_ai_update'
      ? 'Instruction: Apply the requested updates to the existing PR/branch and stop once the PR is updated and ready for review.'
      : 'Instruction: Implement this task on a branch, prepare/open a PR, and stop once the PR is ready for review.',
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function cancelScheduledCard(cardId: string): void {
  const existing = pendingTimers.get(cardId);
  if (existing) {
    clearTimeout(existing);
    pendingTimers.delete(cardId);
  }
}

export function scheduleCardIfEligible(
  cardId: string,
  options?: { promoteFromTriage?: boolean },
): void {
  const card = store.getCard(cardId);
  if (!card) return;

  cancelScheduledCard(cardId);

  const shouldPromoteFromTriage = Boolean(options?.promoteFromTriage && card.column === 'triage');
  const isEligible =
    card.column === 'todo' ||
    card.column === 'request_ai_update' ||
    shouldPromoteFromTriage;

  if (!isEligible) {
    if (card.agentStatus === 'queued') {
      store.updateCard(cardId, { agentStatus: 'idle' });
    }
    return;
  }

  const { config } = store.getState();
  if (!config.repoPath.trim()) {
    return;
  }

  store.updateCard(cardId, { agentStatus: 'queued' });
  const delayMs = Math.max(1, config.autoPickDelaySec) * 1000;

  const timer = setTimeout(() => {
    pendingTimers.delete(cardId);
    const latest = store.getCard(cardId);
    if (!latest) return;
    if (latest.column === 'triage') {
      store.updateCard(cardId, { column: 'todo' });
    }
    void runAgentForCard(cardId);
  }, delayMs);

  pendingTimers.set(cardId, timer);
}

export async function runAgentForCard(cardId: string): Promise<void> {
  if (runningCards.has(cardId)) return;

  cancelScheduledCard(cardId);

  const card = store.getCard(cardId);
  if (!card) return;

  const { config } = store.getState();
  const repoPath = config.repoPath.trim();
  if (!repoPath || !fs.existsSync(repoPath)) {
    store.updateCard(cardId, { agentStatus: 'error', agentProgress: undefined });
    store.addComment(
      cardId,
      'agent',
      `❌ Cannot run agent: invalid or missing local repo path "${repoPath || '(empty)'}".`,
    );
    return;
  }

  runningCards.add(cardId);
  const isUpdate = card.column === 'request_ai_update';
  const prompt = buildPrompt(card, config.repoPrompt);
  const [cmd, ...rawBaseArgs] = config.agentCommand.trim().split(/\s+/);
  const { args: resolvedBaseArgs, isStreamJson } = resolveAgentArgs(cmd, rawBaseArgs);
  const args = [...resolvedBaseArgs, prompt];
  const startedAt = new Date().toISOString();
  const initialActivity = `Starting ${cmd}...`;

  store.updateCard(cardId, {
    column: 'in_progress',
    agentStatus: 'running',
    agentProgress: {
      activity: initialActivity,
      log: '',
      startedAt,
      updatedAt: startedAt,
    },
  });

  const headerText = `🤖 ${isUpdate ? 'Updating PR' : 'Starting task'} in \`${repoPath}\` using \`${config.agentCommand}\`...\n`;
  const progressComment = store.addComment(cardId, 'agent', headerText);
  const parser = new StreamProgressParser({ isStreamJson, initialActivity });

  let flushTimer: NodeJS.Timeout | null = null;
  let lastFlushAt = 0;

  const flushProgress = (includeProgress = true) => {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    lastFlushAt = Date.now();
    const snapshot = parser.getSnapshot();
    const combinedLog = truncateLog(headerText + snapshot.log);
    if (progressComment) {
      store.updateComment(cardId, progressComment.id, combinedLog);
    }
    if (includeProgress) {
      store.updateCard(cardId, {
        agentProgress: {
          ...snapshot,
          startedAt,
          updatedAt: new Date().toISOString(),
        },
      });
    }
  };

  const scheduleFlush = () => {
    if (flushTimer) return;
    const elapsed = Date.now() - lastFlushAt;
    if (elapsed >= FLUSH_INTERVAL_MS) {
      flushProgress(true);
      return;
    }
    flushTimer = setTimeout(() => flushProgress(true), FLUSH_INTERVAL_MS - elapsed);
  };

  await new Promise<void>((resolve) => {
    let settled = false;
    const child = spawn(cmd, args, {
      cwd: repoPath,
      shell: false,
      env: process.env,
    });

    child.stdout.on('data', (chunk: Buffer) => {
      if (parser.pushStdout(chunk.toString('utf8'))) {
        scheduleFlush();
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      if (parser.pushStderr(chunk.toString('utf8'))) {
        scheduleFlush();
      }
    });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      parser.flush();
      flushProgress(false);
      runningCards.delete(cardId);
      store.updateCard(cardId, { agentStatus: 'error', agentProgress: undefined });
      store.addComment(
        cardId,
        'agent',
        `❌ Failed to launch \`${cmd}\`: ${err.message}. Check your Agent CLI Command in Repo Settings.`,
      );
      resolve();
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      parser.flush();
      flushProgress(false);
      runningCards.delete(cardId);
      if (code === 0) {
        store.updateCard(cardId, {
          column: 'pr_review',
          agentStatus: 'idle',
          agentProgress: undefined,
        });
        store.addComment(
          cardId,
          'agent',
          `✅ Agent finished (exit 0). Moved to **PR Review** for your review.`,
        );
      } else {
        store.updateCard(cardId, { agentStatus: 'error', agentProgress: undefined });
        store.addComment(
          cardId,
          'agent',
          `⚠️ Agent exited with code ${code}. Review the output above and retry.`,
        );
      }
      resolve();
    });
  });
}
