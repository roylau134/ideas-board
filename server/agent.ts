import { spawn } from 'node:child_process';
import fs from 'node:fs';
import type { Card } from '../src/types.js';
import { extractPrUrl } from '../src/pr.js';
import { getGitSnapshot, resolvePullRequest } from './pr.js';
import { store } from './store.js';

const pendingTimers = new Map<string, NodeJS.Timeout>();
const runningCards = new Set<string>();
const MAX_AGENT_OUTPUT_CHARS = 65536;
const PR_SCAN_OVERLAP_CHARS = 512;

export function buildPrompt(card: Card, repoPrompt: string): string {
  const commentsText = card.comments
    .map((c) => `[${c.author.toUpperCase()} @ ${c.createdAt}]: ${c.text}`)
    .join('\n');

  return [
    repoPrompt ? `Repository Context:\n${repoPrompt}\n` : '',
    `Task Title: ${card.title}`,
    card.description ? `Task Description:\n${card.description}` : '',
    card.prUrl ? `PR URL: ${card.prUrl}` : '',
    commentsText ? `Comment History:\n${commentsText}` : '',
    card.column === 'request_ai_update'
      ? `Instruction: Apply the requested updates to the existing PR/branch${card.prUrl ? ` (${card.prUrl})` : ''}, push the updates, output the PR URL on its own line as \`PR_URL: <url>\`, and stop once the PR is updated and ready for review.`
      : 'Instruction: Implement this task on a new branch, commit and push your changes, open a PR (e.g. with `gh pr create --title ... --body ...`), output the PR URL on its own line as `PR_URL: <url>`, and stop once the PR is ready for review.',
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
  const startSnapshot = await getGitSnapshot(repoPath);

  let logBuffer = progressComment?.text ?? '';
  let agentOutput = '';
  let scanTail = '';
  let detectedPrUrl: string | undefined;

  await new Promise<void>((resolve) => {
    const child = spawn(cmd, args, {
      cwd: repoPath,
      shell: false,
      env: process.env,
    });

    const appendLog = (chunk: Buffer) => {
      const text = chunk.toString('utf8');

      const matchedUrl = extractPrUrl(scanTail + text);
      if (matchedUrl) {
        detectedPrUrl = matchedUrl;
      }
      scanTail = (scanTail + text).slice(-PR_SCAN_OVERLAP_CHARS);

      agentOutput += text;
      if (agentOutput.length > MAX_AGENT_OUTPUT_CHARS) {
        agentOutput = agentOutput.slice(-MAX_AGENT_OUTPUT_CHARS);
      }

      logBuffer += text;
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
      void (async () => {
        try {
          if (code === 0) {
            const latestCard = store.getCard(cardId) ?? card;
            const resolution = await resolvePullRequest({
              repoPath,
              card: latestCard,
              agentOutput,
              detectedPrUrl,
              startSnapshot,
            });
            runningCards.delete(cardId);
            if (resolution.status === 'ready') {
              store.updateCard(cardId, {
                column: 'pr_review',
                agentStatus: 'idle',
                ...(resolution.prUrl ? { prUrl: resolution.prUrl } : {}),
              });
              store.addComment(cardId, 'agent', resolution.message);
            } else {
              store.updateCard(cardId, { agentStatus: 'error' });
              store.addComment(cardId, 'agent', resolution.message);
            }
          } else {
            runningCards.delete(cardId);
            store.updateCard(cardId, { agentStatus: 'error' });
            store.addComment(
              cardId,
              'agent',
              `⚠️ Agent exited with code ${code}. Review the output above and retry.`,
            );
          }
        } catch (err) {
          runningCards.delete(cardId);
          const message = err instanceof Error ? err.message : String(err);
          store.updateCard(cardId, { agentStatus: 'error' });
          store.addComment(
            cardId,
            'agent',
            `⚠️ Failed to verify or create PR: ${message}`,
          );
        } finally {
          resolve();
        }
      })();
    });
  });
}
