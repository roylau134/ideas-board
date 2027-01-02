import path from 'node:path';

import type { Card } from '../../../shared/types.js';
import { AgentProgressTracker } from '../../agent-progress/tracker.js';
import { extractReferencePrs } from '../../pr-sync/parsers/parsers.js';
import { store } from '../../store.js';
import {
  cleanupOrphanedRunDirs,
  findPersistedSpecForCard,
  isProcessAlive,
  readJsonSafe,
  removeRunDirSafe,
} from '../run-files.js';
import { attachToRun, RUN_STARTUP_GRACE_MS } from '../run-watcher.js';
import { pendingTimers, runningCards } from '../state.js';
import type {
  AgentRecoveryResult,
  ExitMeta,
  RunnerMeta,
  StopSpec,
} from '../types.js';

const markCardStaleInterrupted = (
  card: Card,
  nowIso: string,
  reason = 'Interrupted by server restart.',
): void => {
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
};

export const recoverAgentsOnStartup = (options?: {
  heartbeatIntervalMs?: number;
}): AgentRecoveryResult => {
  const reattached: string[] = [];
  const finalized: string[] = [];
  const reconciled: string[] = [];
  const nowIso = new Date().toISOString();

  store.getState().cards.forEach((card) => {
    if (runningCards.has(card.id) || pendingTimers.has(card.id)) {
      return;
    }

    if (card.agentStatus === 'running') {
      const persisted = findPersistedSpecForCard(card);
      if (persisted) {
        const { runDir, spec } = persisted;
        const exitMeta = readJsonSafe<ExitMeta>(path.join(runDir, 'exit.json'));
        const runnerMeta = readJsonSafe<RunnerMeta>(
          path.join(runDir, 'runner.json'),
        );
        const stopSpec = readJsonSafe<StopSpec>(path.join(runDir, 'stop.json'));
        const startedMs = Date.parse(spec.startedAt) || 0;
        const withinStartupGrace =
          !runnerMeta && Date.now() - startedMs < RUN_STARTUP_GRACE_MS;
        const alive =
          isProcessAlive(runnerMeta?.runnerPid) ||
          isProcessAlive(runnerMeta?.childPid) ||
          withinStartupGrace;

        if (exitMeta || alive) {
          const tracker = new AgentProgressTracker({
            runId: spec.runId,
            pid:
              runnerMeta?.childPid ??
              runnerMeta?.runnerPid ??
              card.agentProgress?.pid,
            mode: spec.mode,
            command: spec.command,
            streamFormat: spec.streamFormat,
            initialPrompt:
              spec.initialPrompt ?? card.agentProgress?.initialPrompt,
            initialLog: spec.initialLog,
            initialActivity: spec.initialActivity,
            ignoredPrUrls: extractReferencePrs(card),
            expectedGithubRepo: spec.expectedGithubRepo,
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
          return;
        }

        // Neither exit.json nor a live process exists — clean up dead runDir and reconcile.
        removeRunDirSafe(runDir);
        markCardStaleInterrupted(
          card,
          nowIso,
          stopSpec?.reason ?? 'Interrupted by server restart.',
        );
        reconciled.push(card.id);
        return;
      }

      markCardStaleInterrupted(card, nowIso);
      reconciled.push(card.id);
      return;
    }

    if (card.agentStatus === 'queued') {
      markCardStaleInterrupted(card, nowIso);
      reconciled.push(card.id);
    }
  });

  cleanupOrphanedRunDirs();
  return { reattached, finalized, reconciled };
};

export const reconcileStaleAgentState = (): string[] => {
  return recoverAgentsOnStartup().reconciled;
};
