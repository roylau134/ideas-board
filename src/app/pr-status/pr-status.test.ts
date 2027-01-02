import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { SyncStatus } from '../../shared/types.js';

import {
  extractPrNumber,
  formatCardSyncFeedback,
  formatSyncNotice,
  getPrStatusBadge,
  hasPrConflict,
  isCardMissingPrLink,
  isPrConflicting,
} from './pr-status.js';

const makeSyncStatus = (overrides?: Partial<SyncStatus>): SyncStatus => {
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
};

describe('PR status and sync feedback helpers', () => {
  it('extracts GitHub PR numbers and detects PR Review cards missing a PR link', () => {
    assert.equal(
      extractPrNumber('https://github.com/acme/ideas-board/pull/42'),
      42,
    );
    assert.equal(
      extractPrNumber('https://github.com/acme/ideas-board/pull/8/files?w=1'),
      8,
    );
    assert.equal(
      extractPrNumber('https://github.com/acme/ideas-board/issues/8'),
      null,
    );
    assert.equal(
      extractPrNumber('https://github.com/acme/ideas-board/pull/0'),
      null,
    );
    assert.equal(extractPrNumber(''), null);
    assert.equal(extractPrNumber(undefined), null);

    assert.equal(isCardMissingPrLink({ column: 'pr_review' }), true);
    assert.equal(
      isCardMissingPrLink({ column: 'pr_review', prUrl: '   ' }),
      true,
    );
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

  it('builds PR status badges for all lifecycle, conflict, and review states', () => {
    assert.equal(getPrStatusBadge(undefined), null);
    assert.equal(
      getPrStatusBadge({
        number: 1,
        state: 'merged',
        checkedAt: '2026-12-28T02:30:00.000Z',
      })?.tone,
      'merged',
    );
    assert.equal(
      getPrStatusBadge({
        number: 2,
        state: 'closed',
        checkedAt: '2026-12-28T02:30:00.000Z',
      })?.tone,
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
      getPrStatusBadge({
        number: 6,
        state: 'draft',
        checkedAt: '2026-12-28T02:30:00.000Z',
      })?.tone,
      'draft',
    );
    assert.equal(
      getPrStatusBadge({
        number: 7,
        state: 'open',
        checkedAt: '2026-12-28T02:30:00.000Z',
      })?.tone,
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

  it('formats auto-sync notices and single-card sync feedback for merged, closed, open, missing, and error states', () => {
    assert.equal(formatSyncNotice(null), null);
    assert.equal(
      formatSyncNotice(
        makeSyncStatus({ lastMergedCount: 0, lastClosedCount: 0 }),
      ),
      null,
    );
    assert.equal(
      formatSyncNotice(
        makeSyncStatus({ lastMergedCount: 2, lastClosedCount: 0 }),
      ),
      'Auto-synced: moved 2 merged PRs to Done.',
    );
    assert.equal(
      formatSyncNotice(
        makeSyncStatus({ lastMergedCount: 0, lastClosedCount: 1 }),
      ),
      'Auto-synced: moved 1 closed PR to Triage.',
    );
    assert.equal(
      formatSyncNotice(
        makeSyncStatus({ lastMergedCount: 1, lastClosedCount: 2 }),
      ),
      'Auto-synced: moved 1 merged PR to Done and moved 2 closed PRs to Triage.',
    );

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
      {
        tone: 'warning',
        message: 'PR #11 was closed without merging — auto-moved to Triage.',
      },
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

    assert.deepEqual(formatCardSyncFeedback({ id: 'c5' }, {}), {
      tone: 'warning',
      message:
        'No GitHub PR linked yet — attach a PR URL to enable status checks and auto-move.',
    });
  });
});
