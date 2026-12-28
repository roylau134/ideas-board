import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_HEARTBEAT_INTERVAL_MS, formatDuration } from '../shared/progress.js';
import { isTerminalColumn, type AgentTaskMode, type Card, type RepoConfig } from '../shared/types.js';
import { AgentProgressTracker, buildAgentInvocation } from './agent-progress.js';
import { extractPrUrl } from './pr-sync.js';
import { getDataFilePath, store } from './store.js';

interface AgentRunSpec {
  runId: string;
  cardId: string;
  mode: AgentTaskMode;
  command: string;
  streamFormat: 'stream-json' | 'text';
  cmd: string;
  args: string[];
  cwd: string;
  startedAt: string;
  progressCommentId?: string;
  initialLog: string;
  initialActivity: string;
}

interface RunnerMeta {
  runId: string;
  runnerPid: number;
  childPid: number | null;
  startedAt: string;
}

interface StopSpec {
  reason: string;
  forceKillAfterMs: number;
  requestedAt: string;
}

interface ExitMeta {
  code: number | null;
  signal: string | null;
  spawnError: string | null;
  stoppedBeforeSpawn?: boolean;
  finishedAt: string;
}

interface ActiveRunHandle {
  cardId: string;
  runId: string;
  runDir: string;
  spec: AgentRunSpec;
  done: Promise<void>;
  stop: (options?: { reason?: string; forceKillAfterMs?: number }) => void;
  detach: () => void;
  getRunnerPid: () => number | undefined;
  getChildPid: () => number | undefined;
}

export interface AgentRecoveryResult {
  reattached: string[];
  finalized: string[];
  reconciled: string[];
}

const pendingTimers = new Map<string, NodeJS.Timeout>();
const runningCards = new Set<string>();
const activeRuns = new Map<string, ActiveRunHandle>();
const stoppedCards = new Map<string, string>();

const DEFAULT_FORCE_KILL_MS = 2000;
const RUN_POLL_INTERVAL_MS = 35;
const RUN_LIVENESS_CHECK_INTERVAL_MS = 400;
const RUN_STARTUP_GRACE_MS = 5000;
const RUNNER_SCRIPT_PATH = fileURLToPath(new URL('./agent-runner.mjs', import.meta.url));

let onCardReadyForReviewHook: ((cardId: string) => void) | null = null;

export function setOnCardReadyForReview(hook: ((cardId: string) => void) | null): void {
  onCardReadyForReviewHook = hook;
}

export function getRunsDir(): string {
  return (
    process.env.IDEAS_BOARD_RUNS_DIR ||
    path.join(path.dirname(getDataFilePath()), '.ideas-board-runs')
  );
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  const tmpPath = `${filePath}.${process.pid}.${Math.random().toString(36).slice(2, 6)}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function readJsonSafe<T>(filePath: string): T | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch {
    return null;
  }
}

function removeRunDirSafe(runDir: string): void {
  try {
    fs.rmSync(runDir, { recursive: true, force: true });
  } catch {
    // Ignore cleanup errors.
  }
}

export function isProcessAlive(pid: number | null | undefined): boolean {
  if (typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | undefined)?.code;
    return code === 'EPERM';
  }
}

function signalProcessGroupOrPid(pid: number, signal: NodeJS.Signals): void {
  if (process.platform !== 'win32') {
    try {
      process.kill(-pid, signal);
      return;
    } catch {
      // Fall through to direct pid signal if process group no longer exists.
    }
  }
  try {
    process.kill(pid, signal);
  } catch {
    // Process may have already exited.
  }
}

function createRunId(cardId: string): string {
  const safeCardId = cardId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
  return `run_${safeCardId}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function isAgentRunning(cardId: string): boolean {
  return runningCards.has(cardId);
}

export function isCardRunning(cardId: string): boolean {
  return runningCards.has(cardId);
}

export function waitForActiveRun(cardId: string): Promise<void> | undefined {
  return activeRuns.get(cardId)?.done;
}

export function detachAllActiveAgents(): string[] {
  const detachedCardIds: string[] = [];

  for (const timer of pendingTimers.values()) {
    clearTimeout(timer);
  }
  pendingTimers.clear();

  for (const [cardId, handle] of activeRuns.entries()) {
    handle.detach();
    detachedCardIds.push(cardId);
  }
  activeRuns.clear();
  runningCards.clear();
  stoppedCards.clear();

  return detachedCardIds;
}

export function stopAgentForCard(
  cardId: string,
  options?: { reason?: string; forceKillAfterMs?: number },
): boolean {
  const hadTimer = pendingTimers.has(cardId);
  cancelScheduledCard(cardId);

  const active = activeRuns.get(cardId);
  if (active) {
    active.stop(options);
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

function findPersistedSpecForCard(card: Card): { runDir: string; spec: AgentRunSpec } | null {
  const runsDir = getRunsDir();
  if (!fs.existsSync(runsDir)) return null;

  const runId = card.agentProgress?.runId;
  if (runId) {
    const directDir = path.join(runsDir, runId);
    const directSpec = readJsonSafe<AgentRunSpec>(path.join(directDir, 'spec.json'));
    if (directSpec && directSpec.cardId === card.id) {
      return { runDir: directDir, spec: directSpec };
    }
  }

  let best: { runDir: string; spec: AgentRunSpec; startedMs: number } | null = null;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(runsDir, { withFileTypes: true });
  } catch {
    return null;
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const candidateDir = path.join(runsDir, entry.name);
    const spec = readJsonSafe<AgentRunSpec>(path.join(candidateDir, 'spec.json'));
    if (!spec || spec.cardId !== card.id) continue;
    const startedMs = Date.parse(spec.startedAt) || 0;
    if (!best || startedMs > best.startedMs) {
      best = { runDir: candidateDir, spec, startedMs };
    }
  }

  return best ? { runDir: best.runDir, spec: best.spec } : null;
}

function cleanupOrphanedRunDirs(): void {
  const runsDir = getRunsDir();
  if (!fs.existsSync(runsDir)) return;

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(runsDir, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const runDir = path.join(runsDir, entry.name);
    const spec = readJsonSafe<AgentRunSpec>(path.join(runDir, 'spec.json'));
    if (!spec) {
      removeRunDirSafe(runDir);
      continue;
    }
    if (activeRuns.get(spec.cardId)?.runId === spec.runId) {
      continue;
    }
    const card = store.getCard(spec.cardId);
    if (card && card.agentStatus === 'running') {
      continue;
    }
    const runnerMeta = readJsonSafe<RunnerMeta>(path.join(runDir, 'runner.json'));
    const alive =
      isProcessAlive(runnerMeta?.runnerPid) || isProcessAlive(runnerMeta?.childPid);
    if (!alive) {
      removeRunDirSafe(runDir);
    }
  }
}

function markCardStaleInterrupted(card: Card, nowIso: string, reason = 'Interrupted by server restart.'): void {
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
  store.updateCard(card.id, patch);
}

export function recoverAgentsOnStartup(options?: {
  heartbeatIntervalMs?: number;
}): AgentRecoveryResult {
  const reattached: string[] = [];
  const finalized: string[] = [];
  const reconciled: string[] = [];
  const nowIso = new Date().toISOString();

  for (const card of store.getState().cards) {
    if (runningCards.has(card.id) || pendingTimers.has(card.id)) {
      continue;
    }

    if (card.agentStatus === 'running') {
      const persisted = findPersistedSpecForCard(card);
      if (persisted) {
        const { runDir, spec } = persisted;
        const exitMeta = readJsonSafe<ExitMeta>(path.join(runDir, 'exit.json'));
        const runnerMeta = readJsonSafe<RunnerMeta>(path.join(runDir, 'runner.json'));
        const stopSpec = readJsonSafe<StopSpec>(path.join(runDir, 'stop.json'));
        const startedMs = Date.parse(spec.startedAt) || 0;
        const withinStartupGrace = !runnerMeta && Date.now() - startedMs < RUN_STARTUP_GRACE_MS;
        const alive =
          isProcessAlive(runnerMeta?.runnerPid) ||
          isProcessAlive(runnerMeta?.childPid) ||
          withinStartupGrace;

        if (exitMeta || alive) {
          const tracker = new AgentProgressTracker({
            runId: spec.runId,
            pid: runnerMeta?.childPid ?? runnerMeta?.runnerPid ?? card.agentProgress?.pid,
            mode: spec.mode,
            command: spec.command,
            streamFormat: spec.streamFormat,
            initialLog: spec.initialLog,
            initialActivity: spec.initialActivity,
            now: new Date(spec.startedAt),
          });

          const outcome = attachToRun({
            spec,
            runDir,
            tracker,
            isReattach: true,
            initialRunnerPid: runnerMeta?.runnerPid,
            initialChildPid: runnerMeta?.childPid ?? undefined,
            heartbeatIntervalMs: options?.heartbeatIntervalMs,
          });

          if (outcome === 'finalized') {
            finalized.push(card.id);
          } else {
            reattached.push(card.id);
          }
          continue;
        }

        // Neither exit.json nor a live process exists — clean up dead runDir and reconcile.
        removeRunDirSafe(runDir);
        markCardStaleInterrupted(
          card,
          nowIso,
          stopSpec?.reason ?? 'Interrupted by server restart.',
        );
        reconciled.push(card.id);
        continue;
      }

      markCardStaleInterrupted(card, nowIso);
      reconciled.push(card.id);
      continue;
    }

    if (card.agentStatus === 'queued') {
      markCardStaleInterrupted(card, nowIso);
      reconciled.push(card.id);
    }
  }

  cleanupOrphanedRunDirs();
  return { reattached, finalized, reconciled };
}

export function reconcileStaleAgentState(): string[] {
  return recoverAgentsOnStartup().reconciled;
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
    if (!latest || isTerminalColumn(latest.column)) return;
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

interface AttachToRunParams {
  spec: AgentRunSpec;
  runDir: string;
  tracker: AgentProgressTracker;
  isReattach: boolean;
  initialRunnerPid?: number;
  initialChildPid?: number;
  heartbeatIntervalMs?: number;
}

function attachToRun(params: AttachToRunParams): 'running' | 'finalized' {
  const { spec, runDir, tracker, isReattach } = params;
  const { cardId, mode } = spec;
  const startedAtMs = Date.parse(spec.startedAt) || Date.now();
  const heartbeatIntervalMs = resolveHeartbeatIntervalMs(params.heartbeatIntervalMs);

  const runnerFile = path.join(runDir, 'runner.json');
  const outputFile = path.join(runDir, 'output.ndjson');
  const stopFile = path.join(runDir, 'stop.json');
  const exitFile = path.join(runDir, 'exit.json');

  let runnerPid: number | undefined = params.initialRunnerPid;
  let childPid: number | undefined = params.initialChildPid;
  let outputOffset = 0;
  let finalized = false;
  let detached = false;
  let lastLivenessCheckAt = Date.now();

  let pollTimer: NodeJS.Timeout | undefined;
  let heartbeatTimer: NodeJS.Timeout | undefined;
  let killTimer: NodeJS.Timeout | undefined;
  let fsWatcher: fs.FSWatcher | undefined;
  let tickScheduled = false;

  let resolveDone!: () => void;
  const done = new Promise<void>((resolve) => {
    resolveDone = resolve;
  });

  const stopLocalWatchers = () => {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = undefined;
    }
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = undefined;
    }
    if (killTimer) {
      clearTimeout(killTimer);
      killTimer = undefined;
    }
    if (fsWatcher) {
      try {
        fsWatcher.close();
      } catch {
        // Ignore watcher close errors.
      }
      fsWatcher = undefined;
    }
  };

  const cleanupFinished = () => {
    stopLocalWatchers();
    if (activeRuns.get(cardId)?.runId === spec.runId) {
      activeRuns.delete(cardId);
    }
    runningCards.delete(cardId);
  };

  const readRunnerMeta = (allowStoreUpdate: boolean): boolean => {
    const meta = readJsonSafe<RunnerMeta>(runnerFile);
    if (!meta) return false;
    let changed = false;
    if (typeof meta.runnerPid === 'number' && meta.runnerPid > 0 && runnerPid !== meta.runnerPid) {
      runnerPid = meta.runnerPid;
      changed = true;
    }
    if (typeof meta.childPid === 'number' && meta.childPid > 0 && childPid !== meta.childPid) {
      childPid = meta.childPid;
      changed = true;
    }
    const effectivePid = childPid ?? runnerPid;
    if (effectivePid && tracker.getSnapshot().pid !== effectivePid) {
      tracker.setPid(effectivePid);
      if (allowStoreUpdate && store.getCard(cardId)) {
        store.updateCardProgress(
          cardId,
          spec.progressCommentId,
          tracker.getCommentText(),
          tracker.getSnapshot(),
        );
      }
    }
    return changed;
  };

  const drainOutput = (allowStoreUpdate: boolean): boolean => {
    if (!fs.existsSync(outputFile)) return false;

    let size: number;
    try {
      size = fs.statSync(outputFile).size;
    } catch {
      return false;
    }
    if (size <= outputOffset) return false;

    const bytesToRead = size - outputOffset;
    const buffer = Buffer.allocUnsafe(bytesToRead);
    let bytesRead = 0;
    let fd: number | undefined;
    try {
      fd = fs.openSync(outputFile, 'r');
      bytesRead = fs.readSync(fd, buffer, 0, bytesToRead, outputOffset);
    } catch {
      return false;
    } finally {
      if (fd !== undefined) {
        try {
          fs.closeSync(fd);
        } catch {
          // ignore
        }
      }
    }

    if (bytesRead <= 0) return false;
    const slice = buffer.subarray(0, bytesRead);
    const lastNewline = slice.lastIndexOf(0x0a);
    if (lastNewline === -1) return false;

    const completeText = slice.subarray(0, lastNewline).toString('utf8');
    outputOffset += lastNewline + 1;

    let anyUpdated = false;
    for (const line of completeText.split('\n')) {
      if (!line.trim()) continue;
      try {
        const rec = JSON.parse(line) as { s?: string; t?: number; d?: string };
        if (typeof rec.d !== 'string') continue;
        const source: 'stdout' | 'stderr' = rec.s === 'e' ? 'stderr' : 'stdout';
        const chunk = Buffer.from(rec.d, 'base64');
        const ts = typeof rec.t === 'number' ? new Date(rec.t) : new Date();
        const { updated } = tracker.onChunk(source, chunk, ts);
        if (updated) anyUpdated = true;
      } catch {
        // Ignore malformed record line.
      }
    }

    if (!anyUpdated) return false;

    const current = store.getCard(cardId);
    if (!current) return false;

    const detectedExplicitPrUrl = tracker.getDetectedExplicitPrUrl();
    const detectedPrUrl = tracker.getDetectedPrUrl();
    if (detectedExplicitPrUrl && current.prUrl !== detectedExplicitPrUrl) {
      store.updateCard(cardId, { prUrl: detectedExplicitPrUrl });
    } else if (detectedPrUrl && !current.prUrl) {
      store.updateCard(cardId, { prUrl: detectedPrUrl });
    }

    if (allowStoreUpdate && store.getCard(cardId)) {
      store.updateCardProgress(
        cardId,
        spec.progressCommentId,
        tracker.getCommentText(),
        tracker.getSnapshot(),
      );
    }

    return true;
  };

  const finalizeWithExit = (exitMeta: ExitMeta) => {
    if (finalized || detached) return;
    finalized = true;

    readRunnerMeta(false);
    drainOutput(false);

    const diskStop = readJsonSafe<StopSpec>(stopFile);
    const stopReason = stoppedCards.get(cardId) ?? diskStop?.reason;
    stoppedCards.delete(cardId);

    cleanupFinished();

    const latestCard = store.getCard(cardId);
    if (!latestCard) {
      removeRunDirSafe(runDir);
      resolveDone();
      return;
    }

    const finishedAtMs = Date.parse(exitMeta.finishedAt) || Date.now();
    const finishedDate = new Date(finishedAtMs);
    const elapsedLabel = formatDuration(Math.max(0, finishedAtMs - startedAtMs));

    if (stopReason) {
      tracker.finalize('stopped', `${stopReason} (${elapsedLabel})`, finishedDate);
      const resolvedPrUrl =
        tracker.getDetectedExplicitPrUrl() ?? latestCard.prUrl ?? tracker.getDetectedPrUrl();
      store.updateCardProgress(
        cardId,
        spec.progressCommentId,
        tracker.getCommentText(),
        tracker.getSnapshot(),
      );
      store.updateCard(cardId, {
        agentStatus: 'idle',
        ...(resolvedPrUrl ? { prUrl: resolvedPrUrl } : {}),
      });
      store.addComment(cardId, 'agent', `🛑 ${stopReason}`);
    } else if (exitMeta.spawnError) {
      const failSummary = `Failed to launch ${spec.cmd}: ${exitMeta.spawnError}`;
      tracker.finalize('error', failSummary, finishedDate);
      store.updateCardProgress(
        cardId,
        spec.progressCommentId,
        tracker.getCommentText(),
        tracker.getSnapshot(),
      );
      store.updateCard(cardId, { agentStatus: 'error' });
      store.addComment(
        cardId,
        'agent',
        `❌ Failed to launch \`${spec.cmd}\`: ${exitMeta.spawnError}. Check your Agent CLI Command in Repo Settings.`,
      );
    } else if (exitMeta.code === 0) {
      tracker.flush(finishedDate);
      const detectedExplicit = tracker.getDetectedExplicitPrUrl();
      const detectedAny = tracker.getDetectedPrUrl();
      const resolvedPrUrl = detectedExplicit ?? latestCard.prUrl ?? detectedAny;

      if (tracker.hasHeadlessPermissionDenial() && !detectedAny) {
        tracker.finalize(
          'error',
          `Blocked by headless tool permission denial (${elapsedLabel})`,
          finishedDate,
        );
        store.updateCardProgress(
          cardId,
          spec.progressCommentId,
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
        tracker.finalize('completed', `Finished cleanly in ${elapsedLabel}`, finishedDate);
        store.updateCardProgress(
          cardId,
          spec.progressCommentId,
          tracker.getCommentText(),
          tracker.getSnapshot(),
        );
        const nextColumn = isTerminalColumn(latestCard.column) ? latestCard.column : 'pr_review';
        store.updateCard(cardId, {
          column: nextColumn,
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
      const exitDesc =
        exitMeta.code !== null
          ? `code ${exitMeta.code}`
          : exitMeta.signal
            ? `signal ${exitMeta.signal}`
            : 'unknown status';
      tracker.finalize('error', `Exited with ${exitDesc} after ${elapsedLabel}`, finishedDate);
      const resolvedPrUrl =
        tracker.getDetectedExplicitPrUrl() ?? latestCard.prUrl ?? tracker.getDetectedPrUrl();
      store.updateCardProgress(
        cardId,
        spec.progressCommentId,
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
        `⚠️ Agent exited with ${exitDesc} after ${elapsedLabel}. Review the output above and retry.`,
      );
    }

    removeRunDirSafe(runDir);
    resolveDone();
  };

  const tick = () => {
    if (finalized || detached) return;

    readRunnerMeta(true);
    drainOutput(true);

    const exitMeta = readJsonSafe<ExitMeta>(exitFile);
    if (exitMeta) {
      finalizeWithExit(exitMeta);
      return;
    }

    const now = Date.now();
    if (now - lastLivenessCheckAt >= RUN_LIVENESS_CHECK_INTERVAL_MS) {
      lastLivenessCheckAt = now;
      const pastStartupGrace = now - startedAtMs >= RUN_STARTUP_GRACE_MS;
      const hasKnownRunner = runnerPid !== undefined || childPid !== undefined;
      if (hasKnownRunner || pastStartupGrace) {
        const alive = isProcessAlive(runnerPid) || isProcessAlive(childPid);
        if (!alive) {
          // Re-check exit.json once after seeing process exit to avoid racing runner shutdown.
          const lateExit = readJsonSafe<ExitMeta>(exitFile);
          if (lateExit) {
            finalizeWithExit(lateExit);
            return;
          }
          finalizeWithExit({
            code: null,
            signal: 'SIGKILL',
            spawnError: null,
            finishedAt: new Date().toISOString(),
          });
        }
      }
    }
  };

  const scheduleImmediateTick = () => {
    if (finalized || detached || tickScheduled) return;
    tickScheduled = true;
    queueMicrotask(() => {
      tickScheduled = false;
      tick();
    });
  };

  const handle: ActiveRunHandle = {
    cardId,
    runId: spec.runId,
    runDir,
    spec,
    done,
    getRunnerPid: () => runnerPid,
    getChildPid: () => childPid,
    stop(stopOptions) {
      if (finalized || detached) return;
      const reason = stopOptions?.reason ?? 'Agent stopped by user.';
      const forceKillAfterMs = stopOptions?.forceKillAfterMs ?? DEFAULT_FORCE_KILL_MS;

      if (!stoppedCards.has(cardId)) {
        stoppedCards.set(cardId, reason);
      }

      if (fs.existsSync(runDir)) {
        try {
          writeJsonAtomic(stopFile, {
            reason,
            forceKillAfterMs,
            requestedAt: new Date().toISOString(),
          } satisfies StopSpec);
        } catch {
          // Ignore if runDir was already removed.
        }
      }

      readRunnerMeta(false);

      if (childPid) {
        signalProcessGroupOrPid(childPid, 'SIGTERM');
        if (killTimer) clearTimeout(killTimer);
        const targetChildPid = childPid;
        killTimer = setTimeout(() => {
          killTimer = undefined;
          if (!finalized && !detached && isProcessAlive(targetChildPid)) {
            signalProcessGroupOrPid(targetChildPid, 'SIGKILL');
          }
        }, forceKillAfterMs);
        killTimer.unref();
      }

      if (runnerPid && process.platform !== 'win32') {
        try {
          process.kill(runnerPid, 'SIGUSR2');
        } catch {
          // Runner may have already exited.
        }
      }
    },
    detach() {
      if (finalized || detached) return;
      detached = true;
      stopLocalWatchers();
      resolveDone();
    },
  };

  runningCards.add(cardId);
  activeRuns.set(cardId, handle);

  if (isReattach) {
    readRunnerMeta(false);
    drainOutput(false);

    const existingExit = readJsonSafe<ExitMeta>(exitFile);
    if (existingExit) {
      finalizeWithExit(existingExit);
      return 'finalized';
    }

    tracker.markReattached(new Date());
    if (store.getCard(cardId)) {
      store.updateCardProgress(
        cardId,
        spec.progressCommentId,
        tracker.getCommentText(),
        tracker.getSnapshot(),
      );
    }
  }

  pollTimer = setInterval(tick, RUN_POLL_INTERVAL_MS);

  try {
    fsWatcher = fs.watch(runDir, () => {
      scheduleImmediateTick();
    });
    fsWatcher.on('error', () => {
      // Fall back silently to pollTimer.
    });
  } catch {
    // Poll timer drives everything reliably even if fs.watch is unavailable.
  }

  if (heartbeatIntervalMs > 0) {
    heartbeatTimer = setInterval(() => {
      if (finalized || detached || !store.getCard(cardId)) return;
      tracker.onHeartbeat();
      store.updateCardProgress(
        cardId,
        spec.progressCommentId,
        tracker.getCommentText(),
        tracker.getSnapshot(),
      );
    }, heartbeatIntervalMs);
    heartbeatTimer.unref();
  }

  return 'running';
}

export async function runAgentForCard(
  cardId: string,
  options?: { mode?: AgentTaskMode; heartbeatIntervalMs?: number },
): Promise<void> {
  if (runningCards.has(cardId)) return;

  cancelScheduledCard(cardId);

  const card = store.getCard(cardId);
  if (!card || card.column === 'cancelled') return;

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
  const initialActivity = `${getStartActionLabel(mode)} using ${config.agentCommand.trim()}...`;

  const startedAtMs = Date.now();
  const startedAtIso = new Date(startedAtMs).toISOString();
  const runId = createRunId(cardId);
  const runDir = path.join(getRunsDir(), runId);

  const tracker = new AgentProgressTracker({
    runId,
    mode,
    command: config.agentCommand.trim(),
    streamFormat: invocation.streamFormat,
    initialLog,
    initialActivity,
    now: new Date(startedAtMs),
  });

  store.updateCard(cardId, {
    column: 'in_progress',
    agentStatus: 'running',
    agentProgress: tracker.getSnapshot(),
  });

  const progressComment = store.addComment(cardId, 'agent', initialLog);

  const spec: AgentRunSpec = {
    runId,
    cardId,
    mode,
    command: config.agentCommand.trim(),
    streamFormat: invocation.streamFormat,
    cmd: invocation.cmd,
    args: invocation.args,
    cwd: repoPath,
    startedAt: startedAtIso,
    progressCommentId: progressComment?.id,
    initialLog,
    initialActivity,
  };

  let runnerPid: number | undefined;
  try {
    fs.mkdirSync(runDir, { recursive: true });
    writeJsonAtomic(path.join(runDir, 'spec.json'), spec);

    const runner = spawn(process.execPath, [RUNNER_SCRIPT_PATH, runDir], {
      cwd: repoPath,
      shell: false,
      env: process.env,
      detached: true,
      stdio: 'ignore',
    });
    runner.unref();
    runnerPid = runner.pid;
  } catch (err) {
    runningCards.delete(cardId);
    removeRunDirSafe(runDir);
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
    return;
  }

  if (runnerPid) {
    tracker.setPid(runnerPid);
    store.updateCardProgress(
      cardId,
      progressComment?.id,
      tracker.getCommentText(),
      tracker.getSnapshot(),
    );
  }

  attachToRun({
    spec,
    runDir,
    tracker,
    isReattach: false,
    initialRunnerPid: runnerPid,
    heartbeatIntervalMs: options?.heartbeatIntervalMs,
  });

  const handle = activeRuns.get(cardId);
  if (handle) {
    await handle.done;
  }
}
