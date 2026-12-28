import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  computeRefreshDisplayState,
  extractPrNumber,
  formatCardSyncFeedback,
  formatSyncNotice,
  getPrStatusBadge,
  hasPrConflict,
  isCardMissingPrLink,
  isPrConflicting,
} from './refresh-state.js';
import type { SyncStatus } from '../shared/types.js';

function makeSyncStatus(overrides?: Partial<SyncStatus>): SyncStatus {
  return {
    enabled: true,
    intervalMs: 5000,
    status: 'ok',
    inFlight: false,
    lastStartedAt: '2026-12-28T02:30:00.000Z',
    lastCompletedAt: '2026-12-28T02:30:00.200Z',
    nextSyncAt: '2026-12-28T02:30:05.200Z',
    checkedRepos: 1,
    trackedPrCards: 3,
    untrackedPrReviewCards: 0,
    lastMergedCount: 0,
    lastMergedCardIds: [],
    errors: [],
    ...overrides,
  };
}

describe('auto-refresh visual state helpers', () => {
  const locale = 'en-US';
  const baseNow = Date.parse('2026-12-28T02:30:02.000Z');

  it('extracts GitHub PR numbers and detects PR Review cards missing a PR link', () => {
    assert.equal(extractPrNumber('https://github.com/acme/ideas-board/pull/42'), 42);
    assert.equal(extractPrNumber('https://github.com/acme/ideas-board/pull/8/files?w=1'), 8);
    assert.equal(extractPrNumber('https://github.com/acme/ideas-board/issues/8'), null);
    assert.equal(extractPrNumber('https://github.com/acme/ideas-board/pull/0'), null);
    assert.equal(extractPrNumber(''), null);
    assert.equal(extractPrNumber(undefined), null);

    assert.equal(isCardMissingPrLink({ column: 'pr_review' }), true);
    assert.equal(isCardMissingPrLink({ column: 'pr_review', prUrl: '   ' }), true);
    assert.equal(
      isCardMissingPrLink({
        column: 'pr_review',
        prUrl: 'https://github.com/acme/ideas-board/pull/8',
      }),
      false,
    );
    assert.equal(isCardMissingPrLink({ column: 'todo' }), false);
    assert.equal(isCardMissingPrLink({ column: 'done' }), false);
    assert.equal(isCardMissingPrLink({ column: 'cancelled' }), false);
  });

  it('shows syncing phase while server PR sync or client refresh is in flight', () => {
    const serverSyncing = computeRefreshDisplayState({
      connected: true,
      autoRefreshEnabled: true,
      isRefreshing: false,
      lastUpdatedAt: new Date(baseNow - 1000),
      nextRefreshAt: baseNow + 3000,
      nowMs: baseNow,
      intervalMs: 5000,
      syncStatus: makeSyncStatus({ inFlight: true, status: 'syncing' }),
      lastFetchError: null,
      locale,
    });
    assert.equal(serverSyncing.phase, 'syncing');
    assert.equal(serverSyncing.label, 'Syncing PRs...');
    assert.equal(serverSyncing.progressPct, 100);
    assert.match(serverSyncing.tooltip, /PR merge auto-sync: Running now/);

    const clientRefreshing = computeRefreshDisplayState({
      connected: true,
      autoRefreshEnabled: true,
      isRefreshing: true,
      lastUpdatedAt: null,
      nextRefreshAt: null,
      nowMs: baseNow,
      intervalMs: 5000,
      syncStatus: makeSyncStatus({ inFlight: false }),
      lastFetchError: null,
      locale,
    });
    assert.equal(clientRefreshing.phase, 'syncing');
    assert.equal(clientRefreshing.label, 'Refreshing...');
    assert.equal(clientRefreshing.detail, 'Checking board');
  });

  it('computes active phase countdown, progress bar, and untracked PR Review diagnostics', () => {
    const state = computeRefreshDisplayState({
      connected: true,
      autoRefreshEnabled: true,
      isRefreshing: false,
      lastUpdatedAt: new Date(baseNow - 2000),
      nextRefreshAt: baseNow + 3000,
      nowMs: baseNow,
      intervalMs: 5000,
      syncStatus: makeSyncStatus({
        trackedPrCards: 4,
        untrackedPrReviewCards: 2,
        lastMergedCount: 1,
      }),
      lastFetchError: null,
      locale,
    });

    assert.equal(state.phase, 'active');
    assert.equal(state.label, 'Auto 5s');
    assert.equal(state.countdownSec, 3);
    assert.equal(state.progressPct, 40);
    assert.match(state.detail, /^next 3s · /);
    assert.equal(state.errorSummary, null);
    assert.match(state.tooltip, /Tracked PR cards: 4 \(1 repo\)/);
    assert.match(state.tooltip, /PR Review cards missing PR link: 2/);
    assert.match(state.tooltip, /Last sync moved 1 merged PR\(s\) to Done/);
  });

  it('indicates when server-side PR sync is disabled while client polling is active', () => {
    const state = computeRefreshDisplayState({
      connected: true,
      autoRefreshEnabled: true,
      isRefreshing: false,
      lastUpdatedAt: new Date(baseNow),
      nextRefreshAt: baseNow + 5000,
      nowMs: baseNow,
      intervalMs: 5000,
      syncStatus: makeSyncStatus({ enabled: false, intervalMs: 0, status: 'disabled' }),
      lastFetchError: null,
      locale,
    });

    assert.equal(state.phase, 'active');
    assert.equal(state.label, 'Auto 5s · PR Sync Off');
    assert.match(state.tooltip, /PR merge auto-sync: Disabled on server/);
  });

  it('shows paused state when user pauses auto-refresh', () => {
    const state = computeRefreshDisplayState({
      connected: true,
      autoRefreshEnabled: false,
      isRefreshing: false,
      lastUpdatedAt: new Date(baseNow),
      nextRefreshAt: null,
      nowMs: baseNow,
      intervalMs: 5000,
      syncStatus: makeSyncStatus(),
      lastFetchError: null,
      locale,
    });

    assert.equal(state.phase, 'paused');
    assert.equal(state.label, 'Auto Paused');
    assert.equal(state.countdownSec, null);
    assert.equal(state.progressPct, 0);
    assert.match(state.detail, /^Updated /);
    assert.match(state.tooltip, /Board auto-refresh: Paused/);
  });

  it('surfaces server PR sync errors clearly so stuck PR Review cards are diagnosable', () => {
    const state = computeRefreshDisplayState({
      connected: true,
      autoRefreshEnabled: true,
      isRefreshing: false,
      lastUpdatedAt: new Date(baseNow),
      nextRefreshAt: baseNow + 2000,
      nowMs: baseNow,
      intervalMs: 5000,
      syncStatus: makeSyncStatus({
        status: 'error',
        errors: [{ repo: 'roylau134/ideas-board', message: 'gh auth token expired' }],
      }),
      lastFetchError: null,
      locale,
    });

    assert.equal(state.phase, 'error');
    assert.equal(state.label, 'PR Sync Error');
    assert.equal(state.detail, 'Retry in 2s');
    assert.equal(state.errorSummary, 'roylau134/ideas-board: gh auth token expired');
    assert.match(state.tooltip, /Error: roylau134\/ideas-board: gh auth token expired/);
  });

  it('surfaces offline state when WebSocket is disconnected and fetch fails', () => {
    const state = computeRefreshDisplayState({
      connected: false,
      autoRefreshEnabled: true,
      isRefreshing: false,
      lastUpdatedAt: null,
      nextRefreshAt: baseNow + 4000,
      nowMs: baseNow,
      intervalMs: 5000,
      syncStatus: null,
      lastFetchError: 'Failed to fetch',
      locale,
    });

    assert.equal(state.phase, 'offline');
    assert.equal(state.label, 'Refresh Offline');
    assert.equal(state.detail, 'Retry in 4s');
    assert.equal(state.errorSummary, 'Failed to fetch');
  });

  it('clamps countdown and progress percentage safely at time boundaries', () => {
    const overdue = computeRefreshDisplayState({
      connected: true,
      autoRefreshEnabled: true,
      isRefreshing: false,
      lastUpdatedAt: new Date(baseNow),
      nextRefreshAt: baseNow - 2000,
      nowMs: baseNow,
      intervalMs: 5000,
      syncStatus: makeSyncStatus(),
      lastFetchError: null,
      locale,
    });
    assert.equal(overdue.countdownSec, 1);
    assert.equal(overdue.progressPct, 100);

    const farFuture = computeRefreshDisplayState({
      connected: true,
      autoRefreshEnabled: true,
      isRefreshing: false,
      lastUpdatedAt: new Date(baseNow),
      nextRefreshAt: baseNow + 20000,
      nowMs: baseNow,
      intervalMs: 5000,
      syncStatus: makeSyncStatus(),
      lastFetchError: null,
      locale,
    });
    assert.equal(farFuture.countdownSec, 5);
    assert.equal(farFuture.progressPct, 0);
  });

  it('builds PR status badges for all lifecycle, conflict, and review states', () => {
    assert.equal(getPrStatusBadge(undefined), null);
    assert.equal(
      getPrStatusBadge({ number: 1, state: 'merged', checkedAt: '2026-12-28T02:30:00.000Z' })
        ?.tone,
      'merged',
    );
    assert.equal(
      getPrStatusBadge({ number: 2, state: 'closed', checkedAt: '2026-12-28T02:30:00.000Z' })
        ?.tone,
      'closed',
    );
    assert.equal(
      getPrStatusBadge({
        number: 3,
        state: 'open',
        mergeable: 'conflicting',
        checkedAt: '2026-12-28T02:30:00.000Z',
      })?.label,
      'Conflicts',
    );
    assert.equal(
      getPrStatusBadge({
        number: 4,
        state: 'open',
        reviewDecision: 'changes_requested',
        checkedAt: '2026-12-28T02:30:00.000Z',
      })?.tone,
      'changes',
    );
    assert.equal(
      getPrStatusBadge({
        number: 5,
        state: 'open',
        reviewDecision: 'approved',
        checkedAt: '2026-12-28T02:30:00.000Z',
      })?.tone,
      'approved',
    );
    assert.equal(
      getPrStatusBadge({ number: 6, state: 'draft', checkedAt: '2026-12-28T02:30:00.000Z' })?.tone,
      'draft',
    );
    assert.equal(
      getPrStatusBadge({ number: 7, state: 'open', checkedAt: '2026-12-28T02:30:00.000Z' })?.tone,
      'open',
    );
  });

  it('detects active PR conflicts only for non-done cards with open or draft conflicting PRs', () => {
    assert.equal(isPrConflicting(undefined), false);
    assert.equal(
      isPrConflicting({
        number: 10,
        state: 'open',
        mergeable: 'conflicting',
        checkedAt: '2026-12-28T02:30:00.000Z',
      }),
      true,
    );
    assert.equal(
      isPrConflicting({
        number: 11,
        state: 'draft',
        mergeable: 'conflicting',
        checkedAt: '2026-12-28T02:30:00.000Z',
      }),
      true,
    );
    assert.equal(
      isPrConflicting({
        number: 12,
        state: 'merged',
        mergeable: 'conflicting',
        checkedAt: '2026-12-28T02:30:00.000Z',
      }),
      false,
    );
    assert.equal(
      isPrConflicting({
        number: 13,
        state: 'closed',
        mergeable: 'conflicting',
        checkedAt: '2026-12-28T02:30:00.000Z',
      }),
      false,
    );
    assert.equal(
      isPrConflicting({
        number: 14,
        state: 'open',
        mergeable: 'mergeable',
        checkedAt: '2026-12-28T02:30:00.000Z',
      }),
      false,
    );

    assert.equal(
      hasPrConflict({
        column: 'pr_review',
        prStatus: {
          number: 10,
          state: 'open',
          mergeable: 'conflicting',
          checkedAt: '2026-12-28T02:30:00.000Z',
        },
      }),
      true,
    );
    assert.equal(
      hasPrConflict({
        column: 'done',
        prStatus: {
          number: 10,
          state: 'open',
          mergeable: 'conflicting',
          checkedAt: '2026-12-28T02:30:00.000Z',
        },
      }),
      false,
    );
    assert.equal(
      hasPrConflict({
        column: 'cancelled',
        prStatus: {
          number: 10,
          state: 'open',
          mergeable: 'conflicting',
          checkedAt: '2026-12-28T02:30:00.000Z',
        },
      }),
      false,
    );
  });

  it('formats auto-sync notices, tooltips, and single-card sync feedback for merged, closed, open, missing, and error states', () => {
    assert.equal(formatSyncNotice(null), null);
    assert.equal(formatSyncNotice(makeSyncStatus({ lastMergedCount: 0, lastClosedCount: 0 })), null);
    assert.equal(
      formatSyncNotice(makeSyncStatus({ lastMergedCount: 2, lastClosedCount: 0 })),
      'Auto-synced: moved 2 merged PRs to Done.',
    );
    assert.equal(
      formatSyncNotice(makeSyncStatus({ lastMergedCount: 0, lastClosedCount: 1 })),
      'Auto-synced: moved 1 closed PR to Triage.',
    );
    assert.equal(
      formatSyncNotice(makeSyncStatus({ lastMergedCount: 1, lastClosedCount: 2 })),
      'Auto-synced: moved 1 merged PR to Done and moved 2 closed PRs to Triage.',
    );

    const display = computeRefreshDisplayState({
      connected: true,
      autoRefreshEnabled: true,
      isRefreshing: false,
      lastUpdatedAt: new Date(baseNow),
      nextRefreshAt: baseNow + 3000,
      nowMs: baseNow,
      intervalMs: 5000,
      syncStatus: makeSyncStatus({ lastMergedCount: 1, lastClosedCount: 2 }),
      lastFetchError: null,
      locale,
    });
    assert.match(display.tooltip, /Last sync moved 2 closed PR\(s\) to Triage/);

    assert.deepEqual(
      formatCardSyncFeedback(
        { id: 'c1', prUrl: 'https://github.com/acme/repo/pull/10' },
        { mergedCardIds: ['c1'] },
      ),
      { tone: 'success', message: 'PR #10 is merged — auto-moved to Done.' },
    );

    assert.deepEqual(
      formatCardSyncFeedback(
        { id: 'c2', prUrl: 'https://github.com/acme/repo/pull/11' },
        { closedCardIds: ['c2'] },
      ),
      { tone: 'warning', message: 'PR #11 was closed without merging — auto-moved to Triage.' },
    );

    assert.deepEqual(
      formatCardSyncFeedback(
        { id: 'c3', prUrl: 'https://github.com/acme/repo/pull/12' },
        { errors: [{ repo: 'acme/repo', message: 'auth required' }] },
      ),
      { tone: 'error', message: 'acme/repo: auth required' },
    );

    assert.deepEqual(
      formatCardSyncFeedback(
        {
          id: 'c4',
          prUrl: 'https://github.com/acme/repo/pull/13',
          prStatus: {
            number: 13,
            state: 'open',
            mergeable: 'conflicting',
            checkedAt: '2026-12-28T02:30:00.000Z',
          },
        },
        {},
      ),
      { tone: 'warning', message: 'PR #13 status: Conflicts.' },
    );

    assert.deepEqual(
      formatCardSyncFeedback({ id: 'c5' }, {}),
      {
        tone: 'warning',
        message: 'No GitHub PR linked yet — attach a PR URL to enable status checks and auto-move.',
      },
    );
  });
});
