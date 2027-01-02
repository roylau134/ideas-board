import { detectOutOfCredit } from '../../shared/credit-error/credit-error.js';
import { extractPlanFromOutput } from '../../shared/plan/plan.js';
import { formatDuration } from '../../shared/progress/progress.js';
import { isTerminalColumn } from '../../shared/types.js';
import type { AgentProgressTracker } from '../agent-progress/tracker.js';
import { store } from '../store.js';

import { readJsonSafe, removeRunDirSafe } from './run-files.js';
import {
  notifyCardReadyForReview,
  notifyRunSlotReleased,
  stoppedCards,
} from './state.js';
import type { AgentRunSpec, ExitMeta, StopSpec } from './types.js';

export interface FinalizeRunParams {
  spec: AgentRunSpec;
  runDir: string;
  stopFile: string;
  startedAtMs: number;
  tracker: AgentProgressTracker;
  exitMeta: ExitMeta;
  cleanupFinished: () => void;
}

export const finalizeAgentRun = (params: FinalizeRunParams): void => {
  const {
    spec,
    runDir,
    stopFile,
    startedAtMs,
    tracker,
    exitMeta,
    cleanupFinished,
  } = params;
  const { cardId, mode } = spec;

  const diskStop = readJsonSafe<StopSpec>(stopFile);
  const stopReason = stoppedCards.get(cardId) ?? diskStop?.reason;
  stoppedCards.delete(cardId);

  cleanupFinished();

  const latestCard = store.getCard(cardId);
  if (!latestCard) {
    removeRunDirSafe(runDir);
    notifyRunSlotReleased();
    return;
  }

  const finishedAtMs = Date.parse(exitMeta.finishedAt) || Date.now();
  const finishedDate = new Date(finishedAtMs);
  const elapsedLabel = formatDuration(Math.max(0, finishedAtMs - startedAtMs));

  if (stopReason) {
    tracker.finalize(
      'stopped',
      `${stopReason} (${elapsedLabel})`,
      finishedDate,
    );
    const resolvedPrUrl =
      mode === 'plan'
        ? undefined
        : (tracker.getDetectedExplicitPrUrl() ??
          latestCard.prUrl ??
          tracker.getDetectedPrUrl());
    store.updateCardProgress(
      cardId,
      spec.progressCommentId,
      tracker.getCommentText(),
      tracker.getSnapshot(),
    );
    store.updateCard(cardId, {
      agentStatus: 'idle',
      creditError: undefined,
      ...(resolvedPrUrl ? { prUrl: resolvedPrUrl } : {}),
    });
    store.addComment(cardId, 'system', `🛑 ${stopReason}`);
  } else if (exitMeta.spawnError) {
    const failSummary = `Failed to launch ${spec.cmd}: ${exitMeta.spawnError}`;
    tracker.finalize('error', failSummary, finishedDate);
    store.updateCardProgress(
      cardId,
      spec.progressCommentId,
      tracker.getCommentText(),
      tracker.getSnapshot(),
    );
    store.updateCard(cardId, { agentStatus: 'error', creditError: undefined });
    store.addComment(
      cardId,
      'system',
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
      store.updateCard(cardId, {
        agentStatus: 'error',
        creditError: undefined,
      });
      store.addComment(
        cardId,
        'system',
        mode === 'plan'
          ? `⚠️ Agent exited 0 without producing output due to a headless tool permission denial after ${elapsedLabel}. Kept in **Plan Review**.`
          : `⚠️ Agent exited 0 without producing output due to a headless tool permission denial after ${elapsedLabel}. Kept in **In Progress** instead of moving to PR Review.`,
      );
    } else if (mode === 'plan') {
      const planSource =
        tracker.getFinalResultText() ||
        tracker.getParsedOutputTail() ||
        tracker.getRawOutputTail();
      const planContent = extractPlanFromOutput(planSource);
      tracker.finalize(
        'completed',
        `Plan ready in ${elapsedLabel}`,
        finishedDate,
      );
      store.updateCardProgress(
        cardId,
        spec.progressCommentId,
        tracker.getCommentText(),
        tracker.getSnapshot(),
      );
      const nextColumn = isTerminalColumn(latestCard.column)
        ? latestCard.column
        : 'plan_review';
      store.updateCard(cardId, {
        column: nextColumn,
        agentStatus: 'idle',
        creditError: undefined,
        plan: {
          content: planContent,
          status: 'awaiting_approval',
          generatedAt: finishedDate.toISOString(),
        },
      });
      store.addComment(
        cardId,
        'system',
        `📋 Implementation plan ready (exit 0) in ${elapsedLabel}. Ready in **Plan Review** — review the plan and click **Approve & Implement** when ready.`,
      );
    } else {
      tracker.finalize(
        'completed',
        `Finished cleanly in ${elapsedLabel}`,
        finishedDate,
      );
      store.updateCardProgress(
        cardId,
        spec.progressCommentId,
        tracker.getCommentText(),
        tracker.getSnapshot(),
      );
      const nextColumn = isTerminalColumn(latestCard.column)
        ? latestCard.column
        : 'pr_review';
      store.updateCard(cardId, {
        column: nextColumn,
        agentStatus: 'idle',
        creditError: undefined,
        ...(resolvedPrUrl ? { prUrl: resolvedPrUrl } : {}),
      });
      const doneMessage =
        mode === 'resolve_conflict'
          ? `✅ Merge conflicts resolved (exit 0) in ${elapsedLabel}. Moved to **PR Review** for your review.${resolvedPrUrl ? ` (${resolvedPrUrl})` : ''}`
          : mode === 'continue'
            ? `✅ Continued work from comment (exit 0) in ${elapsedLabel}. Moved to **PR Review** for your review.${resolvedPrUrl ? ` (${resolvedPrUrl})` : ''}`
            : resolvedPrUrl
              ? `✅ Agent finished (exit 0) in ${elapsedLabel}. PR ready for review: ${resolvedPrUrl}`
              : `✅ Agent finished (exit 0) in ${elapsedLabel}. Moved to **PR Review** for your review.`;
      store.addComment(cardId, 'system', doneMessage);
      notifyCardReadyForReview(cardId);
    }
  } else {
    const exitDesc =
      exitMeta.code !== null
        ? `code ${exitMeta.code}`
        : exitMeta.signal
          ? `signal ${exitMeta.signal}`
          : 'unknown status';
    const resolvedPrUrl =
      mode === 'plan'
        ? undefined
        : (tracker.getDetectedExplicitPrUrl() ??
          latestCard.prUrl ??
          tracker.getDetectedPrUrl());
    const creditError = detectOutOfCredit(tracker.getRawOutputTail());

    if (creditError) {
      const resetSuffix = creditError.resetHint
        ? ` (${creditError.resetHint})`
        : '';
      tracker.finalize(
        'out_of_credit',
        `Paused — out of credit${resetSuffix} after ${elapsedLabel}`,
        finishedDate,
      );
      store.updateCardProgress(
        cardId,
        spec.progressCommentId,
        tracker.getCommentText(),
        tracker.getSnapshot(),
      );
      store.updateCard(cardId, {
        agentStatus: 'out_of_credit',
        creditError: {
          ...creditError,
          detectedAt: finishedDate.toISOString(),
        },
        ...(resolvedPrUrl ? { prUrl: resolvedPrUrl } : {}),
      });
      store.addComment(
        cardId,
        'system',
        `⏸️ Agent paused: ran out of credit / quota reached${resetSuffix}. Click **Continue** once credits are available to resume.`,
      );
    } else {
      tracker.finalize(
        'error',
        `Exited with ${exitDesc} after ${elapsedLabel}`,
        finishedDate,
      );
      store.updateCardProgress(
        cardId,
        spec.progressCommentId,
        tracker.getCommentText(),
        tracker.getSnapshot(),
      );
      store.updateCard(cardId, {
        agentStatus: 'error',
        creditError: undefined,
        ...(resolvedPrUrl ? { prUrl: resolvedPrUrl } : {}),
      });
      store.addComment(
        cardId,
        'system',
        `⚠️ Agent exited with ${exitDesc} after ${elapsedLabel}. Review the output above and retry.`,
      );
    }
  }

  removeRunDirSafe(runDir);
  notifyRunSlotReleased();
};
