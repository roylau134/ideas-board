import { spawn } from 'node:child_process';
import fs from 'node:fs';
import type { Card } from '../src/types.js';
import { store } from './store.js';

const pendingTimers = new Map<string, NodeJS.Timeout>();
const runningCards = new Set<string>();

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
    store.updateCard(cardId, { agentStatus: 'error' });
    store.addComment(
      cardId,
      'agent',
      `❌ Cannot run agent: invalid or missing local repo path "${repoPath || '(empty)'}".`,
    );
    return;
  }

  runningCards.add(cardId);
  const isUpdate = card.column === 'request_ai_update';
  store.updateCard(cardId, { column: 'in_progress', agentStatus: 'running' });

  const progressComment = store.addComment(
    cardId,
    'agent',
    `🤖 ${isUpdate ? 'Updating PR' : 'Starting task'} in \`${repoPath}\` using \`${config.agentCommand}\`...\n`,
  );

  const prompt = buildPrompt(card, config.repoPrompt);
  const [cmd, ...baseArgs] = config.agentCommand.trim().split(/\s+/);
  const args = [...baseArgs, prompt];

  let logBuffer = progressComment?.text ?? '';

  await new Promise<void>((resolve) => {
    const child = spawn(cmd, args, {
      cwd: repoPath,
      shell: false,
      env: process.env,
    });

    const appendLog = (chunk: Buffer) => {
      logBuffer += chunk.toString('utf8');
      if (logBuffer.length > 8000) {
        logBuffer = '...(truncated)\n' + logBuffer.slice(-7500);
      }
      if (progressComment) {
        store.updateComment(cardId, progressComment.id, logBuffer);
      }
    };

    child.stdout.on('data', appendLog);
    child.stderr.on('data', appendLog);

    child.on('error', (err) => {
      runningCards.delete(cardId);
      store.updateCard(cardId, { agentStatus: 'error' });
      store.addComment(
        cardId,
        'agent',
        `❌ Failed to launch \`${cmd}\`: ${err.message}. Check your Agent CLI Command in Repo Settings.`,
      );
      resolve();
    });

    child.on('close', (code) => {
      runningCards.delete(cardId);
      if (code === 0) {
        store.updateCard(cardId, { column: 'pr_review', agentStatus: 'idle' });
        store.addComment(
          cardId,
          'agent',
          `✅ Agent finished (exit 0). Moved to **PR Review** for your review.`,
        );
      } else {
        store.updateCard(cardId, { agentStatus: 'error' });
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
