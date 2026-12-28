import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import type { AgentTaskMode, Card } from '../src/types.js';
import { extractExplicitPrUrl, extractPrUrlFromText, resolveCardPrUrl } from '../src/pr.js';
import { store } from './store.js';

const pendingTimers = new Map<string, NodeJS.Timeout>();
const runningCards = new Set<string>();
const runningProcesses = new Map<string, ChildProcess>();
const killTimers = new Map<string, NodeJS.Timeout>();
const stoppedCards = new Map<string, string>();

const DEFAULT_FORCE_KILL_MS = 2000;
const PR_SCAN_OVERLAP_CHARS = 512;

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
    case 'update':
      return 'Updating PR';
    case 'implement':
      return 'Starting task';
  }
}

function getInstruction(mode: AgentTaskMode): string {
  switch (mode) {
    case 'resolve_conflict':
      return 'Instruction: Resolve any merge conflicts on this task\'s PR/branch. Fetch the latest base branch, merge or rebase it into the task branch, resolve all conflict markers cleanly preserving intended behavior from both sides, run the relevant tests/build to verify, commit and push the resolved branch, output the PR URL on its own line as `PR_URL: <url>`, and stop once the PR has no conflicts and is ready for review.';
    case 'update':
      return 'Instruction: Apply the requested updates to the existing PR/branch, push the updates, output the PR URL on its own line as `PR_URL: <url>`, and stop once the PR is updated and ready for review.';
    case 'implement':
      return 'Instruction: Implement this task on a branch, commit and push your changes, prepare/open a PR (e.g. with `gh pr create --title ... --body ...`), output the PR URL on its own line as `PR_URL: <url>`, and stop once the PR is ready for review.';
  }
}

export function buildPrompt(
  card: Card,
  repoPrompt: string,
  explicitMode?: AgentTaskMode,
): string {
  const mode = resolveAgentTaskMode(card, explicitMode);
  const prUrl = resolveCardPrUrl(card);
  const commentsText = card.comments
    .map((c) => `[${c.author.toUpperCase()} @ ${c.createdAt}]: ${c.text}`)
    .join('\n');

  return [
    repoPrompt ? `Repository Context:\n${repoPrompt}\n` : '',
    `Task Title: ${card.title}`,
    card.description ? `Task Description:\n${card.description}` : '',
    prUrl ? `PR URL: ${prUrl}` : '',
    commentsText ? `Comment History:\n${commentsText}` : '',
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
  options?: { mode?: AgentTaskMode },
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

  const prompt = buildPrompt(card, config.repoPrompt, mode);
  const [cmd, ...baseArgs] = config.agentCommand.trim().split(/\s+/);
  const args = [...baseArgs, prompt];

  let logBuffer = progressComment?.text ?? '';
  let scanTail = '';
  let detectedExplicitPrUrl: string | undefined;
  let detectedAnyPrUrl: string | undefined;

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
      const text = chunk.toString('utf8');
      const scanWindow = scanTail + text;
      const explicitPrUrl = extractExplicitPrUrl(scanWindow);
      const anyPrUrl = explicitPrUrl ?? extractPrUrlFromText(scanWindow);
      scanTail = scanWindow.slice(-PR_SCAN_OVERLAP_CHARS);

      if (explicitPrUrl) {
        detectedExplicitPrUrl = explicitPrUrl;
        const current = store.getCard(cardId);
        if (current && current.prUrl !== explicitPrUrl) {
          store.updateCard(cardId, { prUrl: explicitPrUrl });
        }
      } else if (anyPrUrl) {
        detectedAnyPrUrl = anyPrUrl;
        const current = store.getCard(cardId);
        if (current && !current.prUrl) {
          store.updateCard(cardId, { prUrl: anyPrUrl });
        }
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
      if (finalized) return;
      finalized = true;
      cleanup();
      const stopReason = stoppedCards.get(cardId);
      stoppedCards.delete(cardId);
      const latest = store.getCard(cardId);
      if (latest) {
        const preservedPrUrl =
          detectedExplicitPrUrl ?? latest.prUrl ?? detectedAnyPrUrl ?? resolveCardPrUrl(latest);
        if (stopReason) {
          store.updateCard(cardId, {
            agentStatus: 'idle',
            ...(preservedPrUrl ? { prUrl: preservedPrUrl } : {}),
          });
          store.addComment(cardId, 'agent', `🛑 ${stopReason}`);
        } else {
          store.updateCard(cardId, {
            agentStatus: 'error',
            ...(preservedPrUrl ? { prUrl: preservedPrUrl } : {}),
          });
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
      const latest = store.getCard(cardId);
      if (!latest) {
        resolve();
        return;
      }
      const resolvedPrUrl =
        detectedExplicitPrUrl ?? latest.prUrl ?? detectedAnyPrUrl ?? resolveCardPrUrl(latest);
      if (stopReason) {
        store.updateCard(cardId, {
          agentStatus: 'idle',
          ...(resolvedPrUrl ? { prUrl: resolvedPrUrl } : {}),
        });
        store.addComment(cardId, 'agent', `🛑 ${stopReason}`);
      } else if (code === 0) {
        store.updateCard(cardId, {
          column: 'pr_review',
          agentStatus: 'idle',
          ...(resolvedPrUrl ? { prUrl: resolvedPrUrl } : {}),
        });
        const doneMessage =
          mode === 'resolve_conflict'
            ? `✅ Merge conflicts resolved (exit 0). Moved to **PR Review** for your review.${resolvedPrUrl ? ` (${resolvedPrUrl})` : ''}`
            : resolvedPrUrl
              ? `✅ Agent finished (exit 0). PR ready for review: ${resolvedPrUrl}`
              : '✅ Agent finished (exit 0). Moved to **PR Review** for your review.';
        store.addComment(cardId, 'agent', doneMessage);
      } else {
        store.updateCard(cardId, {
          agentStatus: 'error',
          ...(resolvedPrUrl ? { prUrl: resolvedPrUrl } : {}),
        });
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
