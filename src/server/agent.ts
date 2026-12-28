import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import { DEFAULT_HEARTBEAT_INTERVAL_MS, formatDuration } from '../shared/progress.js';
import type { AgentTaskMode, Card, RepoConfig } from '../shared/types.js';
import { AgentProgressTracker, buildAgentInvocation } from './agent-progress.js';
import { extractPrUrl } from './pr-sync.js';
import { store } from './store.js';

const pendingTimers = new Map<string, NodeJS.Timeout>();
const runningCards = new Set<string>();
const runningProcesses = new Map<string, ChildProcess>();
const killTimers = new Map<string, NodeJS.Timeout>();
const stoppedCards = new Map<string, string>();

const DEFAULT_FORCE_KILL_MS = 2000;

let onCardReadyForReviewHook: ((cardId: string) => void) | null = null;

export function setOnCardReadyForReview(hook: ((cardId: string) => void) | null): void {
  onCardReadyForReviewHook = hook;
}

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

  // Reconcile stale running/queued state when no live process/timer exists (e.g., after server restart).
  const card = store.getCard(cardId);
  if (card && (card.agentStatus === 'running' || card.agentStatus === 'queued')) {
    const reason = options?.reason ?? 'Agent stopped by user.';
    const nowIso = new Date().toISOString();
    const patch: Partial<Pick<Card, 'agentStatus' | 'agentProgress'>> = {
      agentStatus: 'idle',
    };
    if (card.agentProgress && !card.agentProgress.finishedAt) {
      patch.agentProgress = {
        ...card.agentProgress,
        phase: 'stopped',
        currentActivity: reason,
        lastHeartbeatAt: nowIso,
        finishedAt: nowIso,
      };
    }
    store.updateCard(cardId, patch);
    return true;
  }

  return false;
}

export function reconcileStaleAgentState(): string[] {
  const reconciled: string[] = [];
  const nowIso = new Date().toISOString();

  for (const card of store.getState().cards) {
    if (
      (card.agentStatus === 'running' || card.agentStatus === 'queued') &&
      !runningCards.has(card.id) &&
      !pendingTimers.has(card.id)
    ) {
      const patch: Partial<Pick<Card, 'agentStatus' | 'agentProgress'>> = {
        agentStatus: 'idle',
      };
      if (card.agentProgress && !card.agentProgress.finishedAt) {
        patch.agentProgress = {
          ...card.agentProgress,
          phase: 'stopped',
          currentActivity: 'Interrupted by server restart.',
          lastHeartbeatAt: nowIso,
          finishedAt: nowIso,
        };
      }
      store.updateCard(card.id, patch);
      reconciled.push(card.id);
    }
  }

  return reconciled;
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
      return 'Instruction: Implement this task on a branch, prepare/open a PR (e.g. with `gh pr create --title ... --body ...`), output the PR URL on its own line as `PR_URL: <url>`, and stop once the PR is ready for review.';
  }
}

export function buildPrompt(
  card: Card,
  repoPrompt: string,
  explicitMode?: AgentTaskMode,
): string {
  const mode = resolveAgentTaskMode(card, explicitMode);
  const prUrl = card.prUrl?.trim() || extractPrUrl(card);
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

export function isAutoPickupPaused(): boolean {
  return Boolean(store.getState().config.autoPickupPaused);
}

export function pauseAutoPickup(): string[] {
  const cancelledSet = new Set<string>();

  for (const [cardId, timer] of pendingTimers.entries()) {
    clearTimeout(timer);
    cancelledSet.add(cardId);
  }
  pendingTimers.clear();

  for (const card of store.getState().cards) {
    if (card.agentStatus === 'queued') {
      cancelledSet.add(card.id);
      store.updateCard(card.id, { agentStatus: 'idle' });
    }
  }

  return Array.from(cancelledSet);
}

export function resumeAutoPickup(): string[] {
  const { config, cards } = store.getState();
  if (config.autoPickupPaused || !config.repoPath.trim()) {
    return [];
  }

  const scheduledCardIds: string[] = [];
  for (const card of cards) {
    if (
      (card.column === 'todo' || card.column === 'request_ai_update') &&
      card.agentStatus === 'idle' &&
      !runningCards.has(card.id)
    ) {
      scheduleCardIfEligible(card.id);
      if (store.getCard(card.id)?.agentStatus === 'queued') {
        scheduledCardIds.push(card.id);
      }
    }
  }

  return scheduledCardIds;
}

export function setAutoPickupPaused(paused: boolean): {
  autoPickupPaused: boolean;
  cancelledCardIds: string[];
  scheduledCardIds: string[];
  config: RepoConfig;
} {
  const prevPaused = isAutoPickupPaused();
  const config = store.updateConfig({ autoPickupPaused: paused });

  if (paused) {
    const cancelledCardIds = pauseAutoPickup();
    return {
      autoPickupPaused: true,
      cancelledCardIds,
      scheduledCardIds: [],
      config,
    };
  }

  const scheduledCardIds = prevPaused ? resumeAutoPickup() : [];
  return {
    autoPickupPaused: false,
    cancelledCardIds: [],
    scheduledCardIds,
    config,
  };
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
  if (config.autoPickupPaused) {
    if (card.agentStatus === 'queued') {
      store.updateCard(cardId, { agentStatus: 'idle' });
    }
    return;
  }

  if (!config.repoPath.trim()) {
    return;
  }

  store.updateCard(cardId, { agentStatus: 'queued' });
  const delayMs = Math.max(1, config.autoPickDelaySec) * 1000;

  const timer = setTimeout(() => {
    pendingTimers.delete(cardId);
    const latest = store.getCard(cardId);
    if (!latest) return;
    if (store.getState().config.autoPickupPaused) {
      if (latest.agentStatus === 'queued') {
        store.updateCard(cardId, { agentStatus: 'idle' });
      }
      return;
    }
    if (latest.column === 'triage') {
      store.updateCard(cardId, { column: 'todo' });
    }
    void runAgentForCard(cardId);
  }, delayMs);

  pendingTimers.set(cardId, timer);
}

function resolveHeartbeatIntervalMs(explicit?: number): number {
  if (explicit !== undefined) return explicit;
  if (process.env.IDEAS_BOARD_HEARTBEAT_MS !== undefined) {
    const parsed = Number(process.env.IDEAS_BOARD_HEARTBEAT_MS);
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  return DEFAULT_HEARTBEAT_INTERVAL_MS;
}

export function validateAgentRepoPath(repoPath: string): string | null {
  const trimmed = repoPath.trim();
  if (!trimmed || !fs.existsSync(trimmed)) {
    return `Cannot run agent: invalid or missing local repo path "${trimmed || '(empty)'}".`;
  }
  return null;
}

export function validateAgentCommand(agentCommand: string): string | null {
  const trimmed = agentCommand.trim();
  if (!trimmed) {
    return 'Cannot run agent: local agent CLI command is empty. Configure it in Repo Settings.';
  }
  return null;
}

export async function runAgentForCard(
  cardId: string,
  options?: { mode?: AgentTaskMode; heartbeatIntervalMs?: number },
): Promise<void> {
  if (runningCards.has(cardId)) return;

  cancelScheduledCard(cardId);

  const card = store.getCard(cardId);
  if (!card) return;

  const { config } = store.getState();
  const repoPath = config.repoPath.trim();
  const repoPathError = validateAgentRepoPath(repoPath);
  if (repoPathError) {
    store.updateCard(cardId, { agentStatus: 'error' });
    store.addComment(cardId, 'agent', `❌ ${repoPathError}`);
    return;
  }

  const commandError = validateAgentCommand(config.agentCommand);
  if (commandError) {
    store.updateCard(cardId, { agentStatus: 'error' });
    store.addComment(cardId, 'agent', `❌ ${commandError}`);
    return;
  }

  runningCards.add(cardId);
  const mode = resolveAgentTaskMode(card, options?.mode);
  const prompt = buildPrompt(card, config.repoPrompt, mode);
  const invocation = buildAgentInvocation(config.agentCommand, prompt);
  const streamNote = invocation.streamFormat === 'stream-json' ? ' (live stream-json)' : '';
  const initialLog = `🤖 ${getStartActionLabel(mode)} in \`${repoPath}\` using \`${config.agentCommand}\`${streamNote}...\n`;

  const startedAtMs = Date.now();
  const tracker = new AgentProgressTracker({
    mode,
    command: config.agentCommand.trim(),
    streamFormat: invocation.streamFormat,
    initialLog,
    initialActivity: `${getStartActionLabel(mode)} using ${config.agentCommand.trim()}...`,
    now: new Date(startedAtMs),
  });

  store.updateCard(cardId, {
    column: 'in_progress',
    agentStatus: 'running',
    agentProgress: tracker.getSnapshot(),
  });

  const progressComment = store.addComment(cardId, 'agent', initialLog);
  const heartbeatIntervalMs = resolveHeartbeatIntervalMs(options?.heartbeatIntervalMs);

  await new Promise<void>((resolve) => {
    let child: ChildProcess;
    try {
      child = spawn(invocation.cmd, invocation.args, {
        cwd: repoPath,
        shell: false,
        env: process.env,
        detached: process.platform !== 'win32',
      });
    } catch (err) {
      runningCards.delete(cardId);
      const message = err instanceof Error ? err.message : String(err);
      const failSummary = `Failed to launch ${invocation.cmd}: ${message}`;
      tracker.finalize('error', failSummary);
      if (store.getCard(cardId)) {
        store.updateCardProgress(
          cardId,
          progressComment?.id,
          tracker.getCommentText(),
          tracker.getSnapshot(),
        );
        store.updateCard(cardId, { agentStatus: 'error' });
        store.addComment(
          cardId,
          'agent',
          `❌ Failed to launch \`${invocation.cmd}\`: ${message}. Check your Agent CLI Command in Repo Settings.`,
        );
      }
      resolve();
      return;
    }

    runningProcesses.set(cardId, child);
    tracker.setPid(child.pid);
    store.updateCardProgress(cardId, progressComment?.id, tracker.getCommentText(), tracker.getSnapshot());

    let finalized = false;
    let heartbeatTimer: NodeJS.Timeout | undefined;

    if (heartbeatIntervalMs > 0) {
      heartbeatTimer = setInterval(() => {
        if (finalized || !store.getCard(cardId)) return;
        tracker.onHeartbeat();
        store.updateCardProgress(
          cardId,
          progressComment?.id,
          tracker.getCommentText(),
          tracker.getSnapshot(),
        );
      }, heartbeatIntervalMs);
      heartbeatTimer.unref();
    }

    const cleanup = () => {
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = undefined;
      }
      clearKillTimer(cardId);
      runningProcesses.delete(cardId);
      runningCards.delete(cardId);
    };

    const handleOutput = (source: 'stdout' | 'stderr', chunk: Buffer) => {
      if (finalized) return;
      const { updated } = tracker.onChunk(source, chunk);
      const current = store.getCard(cardId);
      if (!current) return;

      const detectedExplicitPrUrl = tracker.getDetectedExplicitPrUrl();
      const detectedPrUrl = tracker.getDetectedPrUrl();
      if (detectedExplicitPrUrl && current.prUrl !== detectedExplicitPrUrl) {
        store.updateCard(cardId, { prUrl: detectedExplicitPrUrl });
      } else if (detectedPrUrl && !current.prUrl) {
        store.updateCard(cardId, { prUrl: detectedPrUrl });
      }

      if (updated) {
        store.updateCardProgress(
          cardId,
          progressComment?.id,
          tracker.getCommentText(),
          tracker.getSnapshot(),
        );
      }
    };

    child.stdout?.on('data', (chunk: Buffer) => handleOutput('stdout', chunk));
    child.stderr?.on('data', (chunk: Buffer) => handleOutput('stderr', chunk));

    child.on('error', (err) => {
      if (finalized) return;
      finalized = true;
      cleanup();
      const stopReason = stoppedCards.get(cardId);
      stoppedCards.delete(cardId);
      if (store.getCard(cardId)) {
        if (stopReason) {
          tracker.finalize('stopped', stopReason);
          store.updateCardProgress(
            cardId,
            progressComment?.id,
            tracker.getCommentText(),
            tracker.getSnapshot(),
          );
          store.updateCard(cardId, { agentStatus: 'idle' });
          store.addComment(cardId, 'agent', `🛑 ${stopReason}`);
        } else {
          const failSummary = `Failed to launch ${invocation.cmd}: ${err.message}`;
          tracker.finalize('error', failSummary);
          store.updateCardProgress(
            cardId,
            progressComment?.id,
            tracker.getCommentText(),
            tracker.getSnapshot(),
          );
          store.updateCard(cardId, { agentStatus: 'error' });
          store.addComment(
            cardId,
            'agent',
            `❌ Failed to launch \`${invocation.cmd}\`: ${err.message}. Check your Agent CLI Command in Repo Settings.`,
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
      const latestCard = store.getCard(cardId);
      if (!latestCard) {
        resolve();
        return;
      }
      const elapsedLabel = formatDuration(Date.now() - startedAtMs);
      if (stopReason) {
        tracker.finalize('stopped', `${stopReason} (${elapsedLabel})`);
        const resolvedPrUrl =
          tracker.getDetectedExplicitPrUrl() ?? latestCard.prUrl ?? tracker.getDetectedPrUrl();
        store.updateCardProgress(
          cardId,
          progressComment?.id,
          tracker.getCommentText(),
          tracker.getSnapshot(),
        );
        store.updateCard(cardId, {
          agentStatus: 'idle',
          ...(resolvedPrUrl ? { prUrl: resolvedPrUrl } : {}),
        });
        store.addComment(cardId, 'agent', `🛑 ${stopReason}`);
      } else if (code === 0) {
        tracker.flush();
        const detectedExplicit = tracker.getDetectedExplicitPrUrl();
        const detectedAny = tracker.getDetectedPrUrl();
        const resolvedPrUrl = detectedExplicit ?? latestCard.prUrl ?? detectedAny;

        if (tracker.hasHeadlessPermissionDenial() && !detectedAny) {
          tracker.finalize(
            'error',
            `Blocked by headless tool permission denial (${elapsedLabel})`,
          );
          store.updateCardProgress(
            cardId,
            progressComment?.id,
            tracker.getCommentText(),
            tracker.getSnapshot(),
          );
          store.updateCard(cardId, { agentStatus: 'error' });
          store.addComment(
            cardId,
            'agent',
            `⚠️ Agent exited 0 without producing output due to a headless tool permission denial after ${elapsedLabel}. Kept in **In Progress** instead of moving to PR Review.`,
          );
        } else {
          tracker.finalize('completed', `Finished cleanly in ${elapsedLabel}`);
          store.updateCardProgress(
            cardId,
            progressComment?.id,
            tracker.getCommentText(),
            tracker.getSnapshot(),
          );
          store.updateCard(cardId, {
            column: 'pr_review',
            agentStatus: 'idle',
            ...(resolvedPrUrl ? { prUrl: resolvedPrUrl } : {}),
          });
          const doneMessage =
            mode === 'resolve_conflict'
              ? `✅ Merge conflicts resolved (exit 0) in ${elapsedLabel}. Moved to **PR Review** for your review.${resolvedPrUrl ? ` (${resolvedPrUrl})` : ''}`
              : resolvedPrUrl
                ? `✅ Agent finished (exit 0) in ${elapsedLabel}. PR ready for review: ${resolvedPrUrl}`
                : `✅ Agent finished (exit 0) in ${elapsedLabel}. Moved to **PR Review** for your review.`;
          store.addComment(cardId, 'agent', doneMessage);
          onCardReadyForReviewHook?.(cardId);
        }
      } else {
        tracker.finalize('error', `Exited with code ${code} after ${elapsedLabel}`);
        const resolvedPrUrl =
          tracker.getDetectedExplicitPrUrl() ?? latestCard.prUrl ?? tracker.getDetectedPrUrl();
        store.updateCardProgress(
          cardId,
          progressComment?.id,
          tracker.getCommentText(),
          tracker.getSnapshot(),
        );
        store.updateCard(cardId, {
          agentStatus: 'error',
          ...(resolvedPrUrl ? { prUrl: resolvedPrUrl } : {}),
        });
        store.addComment(
          cardId,
          'agent',
          `⚠️ Agent exited with code ${code} after ${elapsedLabel}. Review the output above and retry.`,
        );
      }
      resolve();
    });
  });
}
