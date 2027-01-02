import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { AgentProgress, Card } from '../../shared/types.js';

import {
  getAgentTaskModeLabel,
  getCardResolveConflictButtonState,
  getCardStatusBadge,
  getResolveConflictButtonState,
  getResolveConflictFeedbackState,
  isResolvingConflict,
} from './resolve-conflict.js';

const makeProgress = (
  overrides: Partial<AgentProgress> = {},
): AgentProgress => {
  return {
    pid: 4321,
    mode: 'resolve_conflict',
    command: 'agy -p',
    streamFormat: 'stream-json',
    startedAt: '2026-12-28T03:00:00.000Z',
    lastActivityAt: '2026-12-28T03:00:10.000Z',
    lastHeartbeatAt: '2026-12-28T03:00:10.000Z',
    phase: 'tool_use',
    currentActivity: 'Running git rebase origin/main',
    eventCount: 4,
    outputBytes: 512,
    recentSteps: ['[11:00:00] 🚀 Resolving merge conflicts'],
    ...overrides,
  };
};

const makeCard = (overrides: Partial<Card> = {}): Card => {
  return {
    id: 'card_1',
    title: 'Fix merge conflicts',
    description: '',
    column: 'pr_review',
    agentStatus: 'idle',
    comments: [],
    createdAt: '2026-12-28T02:00:00.000Z',
    updatedAt: '2026-12-28T02:00:00.000Z',
    ...overrides,
  };
};

describe('resolve conflict UI state helpers', () => {
  it('formats agent task mode labels cleanly', () => {
    assert.equal(getAgentTaskModeLabel('resolve_conflict'), 'Resolve Conflict');
    assert.equal(getAgentTaskModeLabel('continue'), 'Continue');
    assert.equal(getAgentTaskModeLabel('update'), 'Update PR');
    assert.equal(getAgentTaskModeLabel('implement'), 'Implement');
  });

  it('detects when a card is actively resolving conflicts', () => {
    assert.equal(
      isResolvingConflict(
        makeCard({
          column: 'in_progress',
          agentStatus: 'running',
          agentProgress: makeProgress({ mode: 'resolve_conflict' }),
        }),
      ),
      true,
    );
    assert.equal(
      isResolvingConflict(
        makeCard({
          column: 'in_progress',
          agentStatus: 'running',
          agentProgress: makeProgress({ mode: 'implement' }),
        }),
      ),
      false,
    );
    assert.equal(
      isResolvingConflict(
        makeCard({
          column: 'pr_review',
          agentStatus: 'idle',
          agentProgress: makeProgress({
            mode: 'resolve_conflict',
            phase: 'completed',
          }),
        }),
      ),
      false,
    );
    assert.equal(
      isResolvingConflict(
        makeCard({ column: 'in_progress', agentStatus: 'running' }),
      ),
      false,
    );
  });

  it('keeps the Resolve Conflict button visible and active after moving to in_progress without prUrl', () => {
    const idlePrReviewCard = makeCard({
      column: 'pr_review',
      prUrl: undefined,
    });
    const idleBtn = getResolveConflictButtonState({
      card: idlePrReviewCard,
      isRequesting: false,
      awaitingPickup: false,
    });
    assert.equal(idleBtn.visible, true);
    assert.equal(idleBtn.disabled, false);
    assert.equal(idleBtn.active, false);
    assert.equal(idleBtn.label, 'Resolve Conflict');

    const startingBtn = getResolveConflictButtonState({
      card: idlePrReviewCard,
      isRequesting: true,
      awaitingPickup: false,
    });
    assert.equal(startingBtn.visible, true);
    assert.equal(startingBtn.disabled, true);
    assert.equal(startingBtn.active, true);
    assert.equal(startingBtn.label, 'Starting...');

    const awaitingBtn = getResolveConflictButtonState({
      card: makeCard({
        column: 'in_progress',
        prUrl: undefined,
        agentStatus: 'idle',
      }),
      isRequesting: false,
      awaitingPickup: true,
    });
    assert.equal(awaitingBtn.visible, true);
    assert.equal(awaitingBtn.disabled, true);
    assert.equal(awaitingBtn.active, true);
    assert.equal(awaitingBtn.label, 'Starting...');

    const runningCardWithoutPrUrl = makeCard({
      column: 'in_progress',
      prUrl: undefined,
      agentStatus: 'running',
      agentProgress: makeProgress({ mode: 'resolve_conflict' }),
    });
    const runningBtn = getResolveConflictButtonState({
      card: runningCardWithoutPrUrl,
      isRequesting: false,
      awaitingPickup: false,
    });
    assert.equal(runningBtn.visible, true);
    assert.equal(runningBtn.disabled, true);
    assert.equal(runningBtn.active, true);
    assert.equal(runningBtn.label, 'Resolving Conflicts...');

    // After failure or stop in in_progress (still without prUrl), the button remains visible to retry
    const failedConflictCard = makeCard({
      column: 'in_progress',
      prUrl: undefined,
      agentStatus: 'error',
      agentProgress: makeProgress({ mode: 'resolve_conflict', phase: 'error' }),
    });
    const failedBtn = getResolveConflictButtonState({
      card: failedConflictCard,
      isRequesting: false,
      awaitingPickup: false,
    });
    assert.equal(failedBtn.visible, true);
    assert.equal(failedBtn.disabled, false);
    assert.equal(failedBtn.active, false);
    assert.equal(failedBtn.label, 'Resolve Conflict');

    const stoppedConflictCard = makeCard({
      column: 'in_progress',
      prUrl: undefined,
      agentStatus: 'idle',
      agentProgress: makeProgress({
        mode: 'resolve_conflict',
        phase: 'stopped',
      }),
    });
    const stoppedBtn = getResolveConflictButtonState({
      card: stoppedConflictCard,
      isRequesting: false,
      awaitingPickup: false,
    });
    assert.equal(stoppedBtn.visible, true);
    assert.equal(stoppedBtn.disabled, false);

    // Done card without prUrl keeps button hidden even if it previously resolved conflicts
    const doneConflictCard = makeCard({
      column: 'done',
      prUrl: undefined,
      agentStatus: 'idle',
      agentProgress: makeProgress({
        mode: 'resolve_conflict',
        phase: 'completed',
      }),
    });
    const doneBtn = getResolveConflictButtonState({
      card: doneConflictCard,
      isRequesting: false,
      awaitingPickup: false,
    });
    assert.equal(doneBtn.visible, false);

    // Cancelled card keeps button hidden even with prUrl or prior resolve_conflict progress
    const cancelledConflictCard = makeCard({
      column: 'cancelled',
      prUrl: 'https://github.com/org/repo/pull/55',
      agentStatus: 'idle',
      agentProgress: makeProgress({
        mode: 'resolve_conflict',
        phase: 'stopped',
      }),
    });
    const cancelledBtn = getResolveConflictButtonState({
      card: cancelledConflictCard,
      isRequesting: false,
      awaitingPickup: false,
    });
    assert.equal(cancelledBtn.visible, false);
  });

  it('hides Resolve Conflict for non-eligible cards and disables it when another agent mode is running', () => {
    const hiddenBtn = getResolveConflictButtonState({
      card: makeCard({ column: 'todo', prUrl: undefined, agentStatus: 'idle' }),
      isRequesting: false,
      awaitingPickup: false,
    });
    assert.equal(hiddenBtn.visible, false);

    const otherRunningBtn = getResolveConflictButtonState({
      card: makeCard({
        column: 'in_progress',
        prUrl: 'https://github.com/org/repo/pull/5',
        agentStatus: 'running',
        agentProgress: makeProgress({ mode: 'implement' }),
      }),
      isRequesting: false,
      awaitingPickup: false,
    });
    assert.equal(otherRunningBtn.visible, true);
    assert.equal(otherRunningBtn.disabled, true);
    assert.equal(otherRunningBtn.active, false);
    assert.equal(otherRunningBtn.label, 'Resolve Conflict');
    assert.match(otherRunningBtn.title, /already in progress/i);
  });

  it('builds pinned feedback banner states across starting, running, stuck, completed, stopped, and error', () => {
    const baseNow = Date.parse('2026-12-28T03:00:12.000Z');

    assert.equal(
      getResolveConflictFeedbackState({
        card: makeCard({ column: 'pr_review', agentStatus: 'idle' }),
        isRequesting: false,
        awaitingPickup: false,
        triggeredInSession: false,
        actionError: null,
        nowMs: baseNow,
      }),
      null,
    );

    const starting = getResolveConflictFeedbackState({
      card: makeCard({ column: 'pr_review', agentStatus: 'idle' }),
      isRequesting: true,
      awaitingPickup: false,
      triggeredInSession: true,
      actionError: null,
      nowMs: baseNow,
    });
    assert.equal(starting?.tone, 'info');
    assert.equal(starting?.spinning, true);
    assert.match(starting?.title ?? '', /Starting conflict resolution/);

    const running = getResolveConflictFeedbackState({
      card: makeCard({
        column: 'in_progress',
        agentStatus: 'running',
        agentProgress: makeProgress(),
      }),
      isRequesting: false,
      awaitingPickup: false,
      triggeredInSession: true,
      actionError: null,
      nowMs: baseNow,
    });
    assert.equal(running?.tone, 'running');
    assert.equal(running?.spinning, true);
    assert.equal(running?.title, 'Resolving merge conflicts · 12s');
    assert.match(running?.detail ?? '', /Moved to In Progress/);
    assert.match(running?.detail ?? '', /PID 4321/);
    assert.match(running?.detail ?? '', /Running git rebase origin\/main/);

    const stuck = getResolveConflictFeedbackState({
      card: makeCard({
        column: 'in_progress',
        agentStatus: 'running',
        agentProgress: makeProgress({
          lastActivityAt: '2026-12-28T03:00:00.000Z',
        }),
      }),
      isRequesting: false,
      awaitingPickup: false,
      triggeredInSession: false,
      actionError: null,
      nowMs: Date.parse('2026-12-28T03:03:00.000Z'),
    });
    assert.equal(stuck?.tone, 'warning');
    assert.match(stuck?.detail ?? '', /may be stuck/);

    const completed = getResolveConflictFeedbackState({
      card: makeCard({
        column: 'pr_review',
        agentStatus: 'idle',
        agentProgress: makeProgress({
          phase: 'completed',
          finishedAt: '2026-12-28T03:00:20.000Z',
        }),
      }),
      isRequesting: false,
      awaitingPickup: false,
      triggeredInSession: true,
      actionError: null,
      nowMs: baseNow,
    });
    assert.equal(completed?.tone, 'success');
    assert.equal(completed?.spinning, false);
    assert.match(completed?.title ?? '', /Merge conflicts resolved/);

    const stopped = getResolveConflictFeedbackState({
      card: makeCard({
        column: 'in_progress',
        agentStatus: 'idle',
        agentProgress: makeProgress({
          phase: 'stopped',
          currentActivity: 'Agent stopped by user. (10s)',
        }),
      }),
      isRequesting: false,
      awaitingPickup: false,
      triggeredInSession: true,
      actionError: null,
      nowMs: baseNow,
    });
    assert.equal(stopped?.tone, 'warning');
    assert.match(stopped?.title ?? '', /Conflict resolution stopped/);

    const outOfCreditConflict = getResolveConflictFeedbackState({
      card: makeCard({
        column: 'in_progress',
        agentStatus: 'out_of_credit',
        agentProgress: makeProgress({
          phase: 'out_of_credit',
          currentActivity: 'Paused — out of credit after 10s',
        }),
      }),
      isRequesting: false,
      awaitingPickup: false,
      triggeredInSession: true,
      actionError: null,
      nowMs: baseNow,
    });
    assert.equal(outOfCreditConflict, null);

    const failedRun = getResolveConflictFeedbackState({
      card: makeCard({
        column: 'in_progress',
        agentStatus: 'error',
        agentProgress: makeProgress({
          phase: 'error',
          currentActivity: 'Exited with code 1 after 8s',
        }),
      }),
      isRequesting: false,
      awaitingPickup: false,
      triggeredInSession: true,
      actionError: null,
      nowMs: baseNow,
    });
    assert.equal(failedRun?.tone, 'error');
    assert.match(failedRun?.detail ?? '', /Exited with code 1/);

    const actionErr = getResolveConflictFeedbackState({
      card: makeCard({ column: 'pr_review', agentStatus: 'error' }),
      isRequesting: false,
      awaitingPickup: false,
      triggeredInSession: false,
      actionError:
        'Cannot run agent: invalid or missing local repo path "(empty)".',
      nowMs: baseNow,
    });
    assert.equal(actionErr?.tone, 'error');
    assert.equal(actionErr?.spinning, false);
    assert.match(actionErr?.detail ?? '', /invalid or missing local repo path/);
  });

  it('builds distinct board/header status badges for resolving conflicts and other agent states', () => {
    assert.equal(getCardStatusBadge(makeCard({ agentStatus: 'idle' })), null);

    const startingBadge = getCardStatusBadge(
      makeCard({ agentStatus: 'idle' }),
      {
        resolvingStarting: true,
      },
    );
    assert.deepEqual(startingBadge, {
      label: 'Starting conflict fix',
      variant: 'resolving',
      spinning: true,
    });

    const resolvingBadge = getCardStatusBadge(
      makeCard({
        agentStatus: 'running',
        agentProgress: makeProgress({ mode: 'resolve_conflict' }),
      }),
    );
    assert.deepEqual(resolvingBadge, {
      label: 'Resolving conflicts',
      variant: 'resolving',
      spinning: true,
    });

    const updateBadge = getCardStatusBadge(
      makeCard({
        agentStatus: 'running',
        agentProgress: makeProgress({ mode: 'update' }),
      }),
    );
    assert.deepEqual(updateBadge, {
      label: 'Updating PR',
      variant: 'running',
      spinning: true,
    });

    const implementBadge = getCardStatusBadge(
      makeCard({
        agentStatus: 'running',
        agentProgress: makeProgress({ mode: 'implement' }),
      }),
    );
    assert.deepEqual(implementBadge, {
      label: 'Running',
      variant: 'running',
      spinning: true,
    });

    assert.deepEqual(getCardStatusBadge(makeCard({ agentStatus: 'queued' })), {
      label: 'Queued',
      variant: 'queued',
      spinning: false,
    });

    assert.deepEqual(
      getCardStatusBadge(makeCard({ agentStatus: 'out_of_credit' })),
      {
        label: 'Out of credit',
        variant: 'out_of_credit',
        spinning: false,
      },
    );

    assert.deepEqual(
      getCardStatusBadge(
        makeCard({
          agentStatus: 'error',
          comments: [
            {
              id: 'c1',
              author: 'agent',
              text: '🤖 Starting task...\nAGY_ERROR: {"short_error":"RESOURCE_EXHAUSTED (code 429): Individual quota reached.","status":"RESOURCE_EXHAUSTED","error_code":429}',
              createdAt: '2026-12-28T03:00:00.000Z',
            },
          ],
        }),
      ),
      {
        label: 'Out of credit',
        variant: 'out_of_credit',
        spinning: false,
      },
    );

    assert.deepEqual(getCardStatusBadge(makeCard({ agentStatus: 'error' })), {
      label: 'Error',
      variant: 'error',
      spinning: false,
    });
  });

  it('computes compact card-level Resolve Conflict button state when conflicts are detected', () => {
    const conflictingStatus = {
      number: 42,
      state: 'open' as const,
      mergeable: 'conflicting' as const,
      checkedAt: '2026-12-28T03:00:00.000Z',
    };

    // Shown and enabled for conflicting PR cards in active columns
    const conflictBtn = getCardResolveConflictButtonState({
      card: makeCard({
        column: 'pr_review',
        prStatus: conflictingStatus,
        agentStatus: 'idle',
      }),
      isRequesting: false,
    });
    assert.equal(conflictBtn.visible, true);
    assert.equal(conflictBtn.disabled, false);
    assert.equal(conflictBtn.active, false);
    assert.equal(conflictBtn.label, 'Resolve Conflict');

    // Shows active spinning state while POST request is in flight
    const startingBtn = getCardResolveConflictButtonState({
      card: makeCard({
        column: 'pr_review',
        prStatus: conflictingStatus,
        agentStatus: 'idle',
      }),
      isRequesting: true,
    });
    assert.equal(startingBtn.visible, true);
    assert.equal(startingBtn.disabled, true);
    assert.equal(startingBtn.active, true);
    assert.equal(startingBtn.label, 'Starting...');

    // Hidden once conflict-resolution agent is running (status pill + Kill button take over)
    const resolvingBtn = getCardResolveConflictButtonState({
      card: makeCard({
        column: 'in_progress',
        prStatus: conflictingStatus,
        agentStatus: 'running',
        agentProgress: makeProgress({ mode: 'resolve_conflict' }),
      }),
      isRequesting: false,
    });
    assert.equal(resolvingBtn.visible, false);

    // Visible but disabled when another agent mode is already running on the conflicting card
    const otherRunningBtn = getCardResolveConflictButtonState({
      card: makeCard({
        column: 'in_progress',
        prStatus: conflictingStatus,
        agentStatus: 'running',
        agentProgress: makeProgress({ mode: 'implement' }),
      }),
      isRequesting: false,
    });
    assert.equal(otherRunningBtn.visible, true);
    assert.equal(otherRunningBtn.disabled, true);
    assert.equal(otherRunningBtn.active, false);

    // Hidden when no conflict is detected, or card is done, or PR is merged/closed
    assert.equal(
      getCardResolveConflictButtonState({
        card: makeCard({
          column: 'pr_review',
          prStatus: { ...conflictingStatus, mergeable: 'mergeable' },
        }),
        isRequesting: false,
      }).visible,
      false,
    );
    assert.equal(
      getCardResolveConflictButtonState({
        card: makeCard({ column: 'done', prStatus: conflictingStatus }),
        isRequesting: false,
      }).visible,
      false,
    );
    assert.equal(
      getCardResolveConflictButtonState({
        card: makeCard({ column: 'cancelled', prStatus: conflictingStatus }),
        isRequesting: false,
      }).visible,
      false,
    );
    assert.equal(
      getCardResolveConflictButtonState({
        card: makeCard({
          column: 'pr_review',
          prStatus: { ...conflictingStatus, state: 'merged' },
        }),
        isRequesting: false,
      }).visible,
      false,
    );
  });
});
