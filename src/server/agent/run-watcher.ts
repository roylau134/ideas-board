import fs from 'node:fs';
import path from 'node:path';

import { DEFAULT_HEARTBEAT_INTERVAL_MS } from '../../shared/progress/progress.js';
import type { AgentProgressTracker } from '../agent-progress/tracker.js';
import { store } from '../store.js';

import {
  isProcessAlive,
  readJsonSafe,
  signalProcessGroupOrPid,
  writeJsonAtomic,
} from './run-files.js';
import { finalizeAgentRun } from './run-finalizer.js';
import { activeRuns, runningCards, stoppedCards } from './state.js';
import type {
  ActiveRunHandle,
  AgentRunSpec,
  ExitMeta,
  RunnerMeta,
  StopSpec,
} from './types.js';

export const DEFAULT_FORCE_KILL_MS = 2000;
const RUN_POLL_INTERVAL_MS = 35;
const RUN_LIVENESS_CHECK_INTERVAL_MS = 400;
export const RUN_STARTUP_GRACE_MS = 5000;

const resolveHeartbeatIntervalMs = (explicit?: number): number => {
  if (explicit !== undefined) return explicit;
  if (process.env.IDEAS_BOARD_HEARTBEAT_MS !== undefined) {
    const parsed = Number(process.env.IDEAS_BOARD_HEARTBEAT_MS);
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  return DEFAULT_HEARTBEAT_INTERVAL_MS;
};

export interface AttachToRunParams {
  spec: AgentRunSpec;
  runDir: string;
  tracker: AgentProgressTracker;
  isReattach: boolean;
  initialRunnerPid?: number;
  initialChildPid?: number;
  heartbeatIntervalMs?: number;
}

export const attachToRun = (
  params: AttachToRunParams,
): 'running' | 'finalized' => {
  const { spec, runDir, tracker, isReattach } = params;
  const { cardId } = spec;
  const startedAtMs = Date.parse(spec.startedAt) || Date.now();
  const heartbeatIntervalMs = resolveHeartbeatIntervalMs(
    params.heartbeatIntervalMs,
  );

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
    if (
      typeof meta.runnerPid === 'number' &&
      meta.runnerPid > 0 &&
      runnerPid !== meta.runnerPid
    ) {
      runnerPid = meta.runnerPid;
      changed = true;
    }
    if (
      typeof meta.childPid === 'number' &&
      meta.childPid > 0 &&
      childPid !== meta.childPid
    ) {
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
    let bytesRead: number;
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
    completeText.split('\n').forEach((line) => {
      if (!line.trim()) return;
      try {
        const rec = JSON.parse(line) as { s?: string; t?: number; d?: string };
        if (typeof rec.d !== 'string') return;
        const source: 'stdout' | 'stderr' = rec.s === 'e' ? 'stderr' : 'stdout';
        const chunk = Buffer.from(rec.d, 'base64');
        const ts = typeof rec.t === 'number' ? new Date(rec.t) : new Date();
        const { updated } = tracker.onChunk(source, chunk, ts);
        if (updated) anyUpdated = true;
      } catch {
        // Ignore malformed record line.
      }
    });

    if (!anyUpdated) return false;

    const current = store.getCard(cardId);
    if (!current) return false;

    if (spec.mode !== 'plan') {
      const detectedExplicitPrUrl = tracker.getDetectedExplicitPrUrl();
      const detectedPrUrl = tracker.getDetectedPrUrl();
      if (detectedExplicitPrUrl && current.prUrl !== detectedExplicitPrUrl) {
        store.updateCard(cardId, { prUrl: detectedExplicitPrUrl });
      } else if (detectedPrUrl && !current.prUrl) {
        store.updateCard(cardId, { prUrl: detectedPrUrl });
      }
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
    finalizeAgentRun({
      spec,
      runDir,
      stopFile,
      startedAtMs,
      tracker,
      exitMeta,
      cleanupFinished,
    });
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
      const forceKillAfterMs =
        stopOptions?.forceKillAfterMs ?? DEFAULT_FORCE_KILL_MS;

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
    fsWatcher = fs.watch(runDir, () => scheduleImmediateTick());
    fsWatcher.on('error', () => {});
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
};
