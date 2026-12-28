import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import type { AgentTaskMode, Card } from '../src/types.js';
import { store } from './store.js';

const pendingTimers = new Map<string, NodeJS.Timeout>();
const runningCards = new Set<string>();
const runningProcesses = new Map<string, ChildProcess>();
const killTimers = new Map<string, NodeJS.Timeout>();
const stoppedCards = new Map<string, string>();

const DEFAULT_FORCE_KILL_MS = 2000;

function signalProcess(child: ChildProcess, signal: NodeJS.Signals): void {
  if (process.platform !== 'win32' && child.pid) {
    try {
      process.kill(-child.pid, signal);
      return;
    } catch {
      // Fall through to direct child.kill if process group no longer exists.
    }
  }
  try {
    child.kill(signal);
  } catch {
    // Process may have already exited.
  }
}

function clearKillTimer(cardId: string): void {
  const timer = killTimers.get(cardId);
  if (timer) {
    clearTimeout(timer);
    killTimers.delete(cardId);
  }
}

export function isAgentRunning(cardId: string): boolean {
  return runningCards.has(cardId);
}

export function stopAgentForCard(
  cardId: string,
  options?: { reason?: string; forceKillAfterMs?: number },
): boolean {
  const hadTimer = pendingTimers.has(cardId);
  cancelScheduledCard(cardId);

  const child = runningProcesses.get(cardId);
  if (child) {
    if (!stoppedCards.has(cardId)) {
      stoppedCards.set(cardId, options?.reason ?? 'Agent stopped by user.');
    }
    signalProcess(child, 'SIGTERM');

    clearKillTimer(cardId);
    const forceKillMs = options?.forceKillAfterMs ?? DEFAULT_FORCE_KILL_MS;
    const timer = setTimeout(() => {
      killTimers.delete(cardId);
      if (runningProcesses.get(cardId) === child) {
        signalProcess(child, 'SIGKILL');
      }
    }, forceKillMs);
    timer.unref();
    killTimers.set(cardId, timer);
    return true;
  }

  if (hadTimer) {
    const card = store.getCard(cardId);
    if (card && card.agentStatus === 'queued') {
      store.updateCard(cardId, { agentStatus: 'idle' });
    }
    return true;
  }

  return false;
}

export function isCardRunning(cardId: string): boolean {
  return runningCards.has(cardId);
}

export function resolveAgentTaskMode(
  card: Pick<Card, 'column'>,
  explicitMode?: AgentTaskMode,
): AgentTaskMode {
  if (explicitMode) return explicitMode;
  return card.column === 'request_ai_update' ? 'update' : 'implement';
}

function getStartActionLabel(mode: AgentTaskMode): string {
  switch (mode) {
    case 'resolve_conflict':
      return 'Resolving merge conflicts';
    case 'continue':
      return 'Continuing work from comment';
    case 'update':
      return 'Updating PR';
    case 'implement':
      return 'Starting task';
  }
}

function getInstruction(mode: AgentTaskMode): string {
  switch (mode) {
    case 'resolve_conflict':
      return 'Instruction: Resolve any merge conflicts on this task\'s PR/branch. Fetch the latest base branch, merge or rebase it into the task branch, resolve all conflict markers cleanly preserving intended behavior from both sides, run the relevant tests/build to verify, commit and push the resolved branch, and stop once the PR has no conflicts and is ready for review.';
    case 'continue':
      return 'Instruction: Continue working on this task by addressing the user comment above. If a branch or PR already exists for this task, update and push to that existing branch/PR; otherwise implement on a new branch and prepare/open a PR. Stop once the requested changes are applied and the PR is ready for review.';
    case 'update':
      return 'Instruction: Apply the requested updates to the existing PR/branch and stop once the PR is updated and ready for review.';
    case 'implement':
      return 'Instruction: Implement this task on a branch, prepare/open a PR, and stop once the PR is ready for review.';
  }
}

export function buildPrompt(
  card: Card,
  repoPrompt: string,
  explicitMode?: AgentTaskMode,
  options?: { triggerCommentId?: string },
): string {
  const mode = resolveAgentTaskMode(card, explicitMode);
  const commentsText = card.comments
    .map((c) => `[${c.author.toUpperCase()} @ ${c.createdAt}]: ${c.text}`)
    .join('\n');

  let triggerCommentText = '';
  if (mode === 'continue') {
    const triggerComment = options?.triggerCommentId
      ? card.comments.find((c) => c.id === options.triggerCommentId && c.author === 'user')
      : [...card.comments].reverse().find((c) => c.author === 'user');
    if (triggerComment) {
      triggerCommentText = `User Comment to Continue From:\n${triggerComment.text}`;
    }
  }

  return [
    repoPrompt ? `Repository Context:\n${repoPrompt}\n` : '',
    `Task Title: ${card.title}`,
    card.description ? `Task Description:\n${card.description}` : '',
    card.prUrl?.trim() ? `PR URL: ${card.prUrl.trim()}` : '',
    commentsText ? `Comment History:\n${commentsText}` : '',
    triggerCommentText,
    getInstruction(mode),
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

export async function runAgentForCard(
  cardId: string,
  options?: { mode?: AgentTaskMode; triggerCommentId?: string },
): Promise<void> {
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
  const mode = resolveAgentTaskMode(card, options?.mode);
  store.updateCard(cardId, { column: 'in_progress', agentStatus: 'running' });

  const progressComment = store.addComment(
    cardId,
    'agent',
    `🤖 ${getStartActionLabel(mode)} in \`${repoPath}\` using \`${config.agentCommand}\`...\n`,
  );

  const prompt = buildPrompt(card, config.repoPrompt, mode, {
    triggerCommentId: options?.triggerCommentId,
  });
  const [cmd, ...baseArgs] = config.agentCommand.trim().split(/\s+/);
  const args = [...baseArgs, prompt];

  let logBuffer = progressComment?.text ?? '';

  await new Promise<void>((resolve) => {
    const child = spawn(cmd, args, {
      cwd: repoPath,
      shell: false,
      env: process.env,
      detached: process.platform !== 'win32',
    });

    runningProcesses.set(cardId, child);
    let finalized = false;

    const cleanup = () => {
      clearKillTimer(cardId);
      runningProcesses.delete(cardId);
      runningCards.delete(cardId);
    };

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
      if (finalized) return;
      finalized = true;
      cleanup();
      const stopReason = stoppedCards.get(cardId);
      stoppedCards.delete(cardId);
      if (store.getCard(cardId)) {
        if (stopReason) {
          store.updateCard(cardId, { agentStatus: 'idle' });
          store.addComment(cardId, 'agent', `🛑 ${stopReason}`);
        } else {
          store.updateCard(cardId, { agentStatus: 'error' });
          store.addComment(
            cardId,
            'agent',
            `❌ Failed to launch \`${cmd}\`: ${err.message}. Check your Agent CLI Command in Repo Settings.`,
          );
        }
      }
      resolve();
    });

    child.on('close', (code) => {
      if (finalized) return;
      finalized = true;
      cleanup();
      const stopReason = stoppedCards.get(cardId);
      stoppedCards.delete(cardId);
      if (!store.getCard(cardId)) {
        resolve();
        return;
      }
      if (stopReason) {
        store.updateCard(cardId, { agentStatus: 'idle' });
        store.addComment(cardId, 'agent', `🛑 ${stopReason}`);
      } else if (code === 0) {
        store.updateCard(cardId, { column: 'pr_review', agentStatus: 'idle' });
        const doneMessage =
          mode === 'resolve_conflict'
            ? '✅ Merge conflicts resolved (exit 0). Moved to **PR Review** for your review.'
            : mode === 'continue'
              ? '✅ Continued work from comment (exit 0). Moved to **PR Review** for your review.'
              : '✅ Agent finished (exit 0). Moved to **PR Review** for your review.';
        store.addComment(cardId, 'agent', doneMessage);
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
