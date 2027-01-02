import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { resolveCardRepo } from '../../../shared/repos/repos.js';
import {
  normalizeMaxConcurrentCards,
  type AgentTaskMode,
  type Card,
  type RunMode,
} from '../../../shared/types.js';
import { buildAgentInvocation } from '../../agent-progress/invocation.js';
import { AgentProgressTracker } from '../../agent-progress/tracker.js';
import { detectLocalGithubRepoSync } from '../../pr-sync/github-cli.js';
import { extractReferencePrs } from '../../pr-sync/parsers/parsers.js';
import { store } from '../../store.js';
import {
  buildPrompt,
  getStartActionLabel,
  resolveAgentTaskMode,
  validateAgentCommand,
  validateAgentRepoPath,
} from '../prompt.js';
import {
  createRunId,
  getRunsDir,
  removeRunDirSafe,
  RUNNER_SCRIPT_PATH,
  writeJsonAtomic,
} from '../run-files.js';
import { attachToRun } from '../run-watcher.js';
import {
  activeRuns,
  cancelScheduledCard,
  clearPendingTimer,
  enqueueWaitingCard,
  isCardQueued,
  pendingTimers,
  runningCards,
  setOnRunSlotReleased,
  waitingQueue,
} from '../state.js';
import type { AgentRunSpec } from '../types.js';

const getMaxConcurrentCards = (): number => {
  return normalizeMaxConcurrentCards(
    store.getState().config.maxConcurrentCards,
  );
};

export const drainQueue = (): void => {
  while (
    waitingQueue.length > 0 &&
    runningCards.size < getMaxConcurrentCards()
  ) {
    const next = waitingQueue.shift();
    if (!next) continue;
    if (runningCards.has(next.cardId)) continue;
    const card = store.getCard(next.cardId);
    if (!card || card.column === 'cancelled') continue;
    void runAgentForCard(next.cardId, {
      mode: next.mode,
      triggerCommentId: next.triggerCommentId,
      heartbeatIntervalMs: next.heartbeatIntervalMs,
    });
  }
};

setOnRunSlotReleased(() => drainQueue());

export const stopAgentForCard = (
  cardId: string,
  options?: { reason?: string; forceKillAfterMs?: number },
): boolean => {
  const hadTimerOrQueue = pendingTimers.has(cardId) || isCardQueued(cardId);
  cancelScheduledCard(cardId);

  const active = activeRuns.get(cardId);
  if (active) {
    active.stop(options);
    return true;
  }

  if (hadTimerOrQueue) {
    const card = store.getCard(cardId);
    if (card && card.agentStatus === 'queued') {
      store.updateCard(cardId, { agentStatus: 'idle' });
    }
    return true;
  }

  // Reconcile stale running/queued state when no live process/timer exists (e.g., after server restart).
  const card = store.getCard(cardId);
  if (
    card &&
    (card.agentStatus === 'running' || card.agentStatus === 'queued')
  ) {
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
};

export const runAgentForCard = async (
  cardId: string,
  options?: {
    mode?: AgentTaskMode;
    runMode?: RunMode;
    triggerCommentId?: string;
    heartbeatIntervalMs?: number;
  },
): Promise<void> => {
  if (runningCards.has(cardId)) return;

  const card = store.getCard(cardId);
  if (!card || card.column === 'cancelled') {
    cancelScheduledCard(cardId);
    return;
  }

  const { config } = store.getState();
  const cardRepo = resolveCardRepo(card, config);
  const repoPath = cardRepo.path.trim();
  const repoPathError = validateAgentRepoPath(repoPath);
  if (repoPathError) {
    cancelScheduledCard(cardId);
    store.updateCard(cardId, { agentStatus: 'error', creditError: undefined });
    store.addComment(cardId, 'system', `❌ ${repoPathError}`);
    return;
  }

  const commandError = validateAgentCommand(config.agentCommand);
  if (commandError) {
    cancelScheduledCard(cardId);
    store.updateCard(cardId, { agentStatus: 'error', creditError: undefined });
    store.addComment(cardId, 'system', `❌ ${commandError}`);
    return;
  }

  if (runningCards.size >= getMaxConcurrentCards()) {
    clearPendingTimer(cardId);
    enqueueWaitingCard({
      cardId,
      mode: options?.mode,
      triggerCommentId: options?.triggerCommentId,
      heartbeatIntervalMs: options?.heartbeatIntervalMs,
    });
    const shouldMoveToInProgress =
      options?.mode === 'implement' && card.column === 'plan_review';
    if (shouldMoveToInProgress) {
      store.updateCard(cardId, {
        column: 'in_progress',
        agentStatus: 'queued',
      });
    } else if (card.agentStatus !== 'queued') {
      store.updateCard(cardId, { agentStatus: 'queued' });
    }
    return;
  }

  cancelScheduledCard(cardId);
  runningCards.add(cardId);
  const runMode: RunMode = options?.runMode ?? 'run';
  const mode = resolveAgentTaskMode(
    card,
    options?.mode,
    runMode,
    Boolean(config.requirePlanApproval),
  );
  const prompt = buildPrompt(card, cardRepo.prompt, mode, {
    runMode,
    triggerCommentId: options?.triggerCommentId,
    requirePlanApproval: Boolean(config.requirePlanApproval),
  });
  const selectedModel = config.agentModel?.trim() || '';
  const invocation = buildAgentInvocation(
    config.agentCommand,
    prompt,
    selectedModel,
  );
  const streamNote =
    invocation.streamFormat === 'stream-json' ? ' (live stream-json)' : '';
  const startIcon = runMode === 'continue' ? '▶️' : '🤖';
  const startLabel = getStartActionLabel(mode, runMode);
  const modelNote = selectedModel ? ` (model: \`${selectedModel}\`)` : '';
  const initialLog = `[Server] ${startIcon} ${startLabel} in \`${repoPath}\` using \`${config.agentCommand}\`${modelNote}${streamNote}...\n`;
  const initialActivity = `${startLabel} using ${config.agentCommand.trim()}${selectedModel ? ` (${selectedModel})` : ''}...`;

  const startedAtMs = Date.now();
  const startedAtIso = new Date(startedAtMs).toISOString();
  const runId = createRunId(cardId);
  const runDir = path.join(getRunsDir(), runId);

  const expectedGithubRepo = detectLocalGithubRepoSync(repoPath) ?? undefined;

  const tracker = new AgentProgressTracker({
    runId,
    mode,
    command: config.agentCommand.trim(),
    streamFormat: invocation.streamFormat,
    initialPrompt: prompt,
    initialLog,
    initialActivity,
    ignoredPrUrls: extractReferencePrs(card),
    expectedGithubRepo,
    now: new Date(startedAtMs),
  });

  store.updateCard(cardId, {
    column: mode === 'plan' ? 'plan_review' : 'in_progress',
    agentStatus: 'running',
    creditError: undefined,
    agentProgress: tracker.getSnapshot(),
  });

  const progressComment = store.addComment(cardId, 'agent', initialLog);

  const spec: AgentRunSpec = {
    runId,
    cardId,
    mode,
    command: config.agentCommand.trim(),
    streamFormat: invocation.streamFormat,
    initialPrompt: prompt,
    cmd: invocation.cmd,
    args: invocation.args,
    cwd: repoPath,
    startedAt: startedAtIso,
    progressCommentId: progressComment?.id,
    initialLog,
    initialActivity,
    expectedGithubRepo,
  };

  let runnerPid: number | undefined;
  try {
    fs.mkdirSync(runDir, { recursive: true });
    writeJsonAtomic(path.join(runDir, 'spec.json'), spec);

    const runnerEnv = selectedModel
      ? { ...process.env, IDEAS_BOARD_AGENT_MODEL: selectedModel }
      : process.env;
    const runner = spawn(process.execPath, [RUNNER_SCRIPT_PATH, runDir], {
      cwd: repoPath,
      shell: false,
      env: runnerEnv,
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
      store.updateCard(cardId, {
        agentStatus: 'error',
        creditError: undefined,
      });
      store.addComment(
        cardId,
        'system',
        `❌ Failed to launch \`${invocation.cmd}\`: ${message}. Check your Agent CLI Command in Repo Settings.`,
      );
    }
    drainQueue();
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
};
