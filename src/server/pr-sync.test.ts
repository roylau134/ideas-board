import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, it } from 'node:test';
import { AUTO_REFRESH_INTERVAL_MS, type Card } from '../shared/types.js';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-board-pr-sync-test-'));
process.env.IDEAS_BOARD_DATA_FILE = path.join(tempDir, 'state.json');

const { store } = await import('./store.js');
const {
  countPrTracking,
  createSyncScheduler,
  extractBranchNames,
  extractMergedPrNumbersFromGitLog,
  extractPrUrl,
  parseGithubPrUrl,
  parseGithubRemoteUrl,
  parseRemotePrItem,
  syncMergedPrs,
  SyncStateTracker,
} = await import('./pr-sync.js');

const createdCardIds: string[] = [];

function createTestCard(overrides?: {
  column?: Card['column'];
  prUrl?: string;
  agentStatus?: Card['agentStatus'];
}) {
  const card = store.createCard({
    title: 'PR sync test card',
    description: 'desc',
    column: overrides?.column ?? 'pr_review',
  });
  if (overrides?.prUrl || overrides?.agentStatus) {
    store.updateCard(card.id, {
      ...(overrides.prUrl ? { prUrl: overrides.prUrl } : {}),
      ...(overrides.agentStatus ? { agentStatus: overrides.agentStatus } : {}),
    });
  }
  createdCardIds.push(card.id);
  return store.getCard(card.id)!;
}

describe('PR merge sync helpers', () => {
  beforeEach(() => {
    for (const id of createdCardIds.splice(0)) {
      store.deleteCard(id);
    }
  });

  it('uses a 5s auto-refresh interval', () => {
    assert.equal(AUTO_REFRESH_INTERVAL_MS, 5000);
  });

  it('parses valid GitHub PR URLs and rejects invalid ones', () => {
    assert.deepEqual(parseGithubPrUrl('https://github.com/acme/ideas/pull/42'), {
      owner: 'acme',
      repo: 'ideas',
      number: 42,
      canonicalUrl: 'https://github.com/acme/ideas/pull/42',
    });

    assert.deepEqual(parseGithubPrUrl('See https://github.com/acme/ideas-board/pull/7/files?w=1).'), {
      owner: 'acme',
      repo: 'ideas-board',
      number: 7,
      canonicalUrl: 'https://github.com/acme/ideas-board/pull/7',
    });

    assert.equal(parseGithubPrUrl('https://github.com/acme/ideas/issues/42'), null);
    assert.equal(parseGithubPrUrl('https://gitlab.com/acme/ideas/pull/42'), null);
    assert.equal(parseGithubPrUrl('https://github.com/acme/ideas/pull/0'), null);
    assert.equal(parseGithubPrUrl('not a url'), null);
  });

  it('detects PR merge conflicts from both mergeable=CONFLICTING and mergeStateStatus=DIRTY', () => {
    assert.equal(
      parseRemotePrItem({
        number: 10,
        state: 'OPEN',
        isDraft: false,
        mergeable: 'CONFLICTING',
        mergeStateStatus: 'DIRTY',
      })?.mergeable,
      'conflicting',
    );
    assert.equal(
      parseRemotePrItem({
        number: 11,
        state: 'OPEN',
        isDraft: false,
        mergeable: 'UNKNOWN',
        mergeStateStatus: 'DIRTY',
      })?.mergeable,
      'conflicting',
    );
    assert.equal(
      parseRemotePrItem({
        number: 12,
        state: 'OPEN',
        isDraft: false,
        mergeable: 'MERGEABLE',
        mergeStateStatus: 'CLEAN',
      })?.mergeable,
      'mergeable',
    );
    assert.equal(
      parseRemotePrItem({
        number: 13,
        state: 'OPEN',
        isDraft: false,
        mergeable: 'UNKNOWN',
        mergeStateStatus: 'UNKNOWN',
      })?.mergeable,
      'unknown',
    );
  });

  it('extracts PR URL with expected precedence and ignores bare user comment URLs', () => {
    const withPrField = createTestCard({ prUrl: 'https://github.com/acme/repo/pull/10/files' });
    store.addComment(withPrField.id, 'agent', 'PR_URL: https://github.com/acme/repo/pull/99');
    assert.equal(
      extractPrUrl(store.getCard(withPrField.id)!),
      'https://github.com/acme/repo/pull/10',
    );

    const withExplicitAndBare = createTestCard();
    store.addComment(withExplicitAndBare.id, 'agent', 'PR_URL: https://github.com/acme/repo/pull/12');
    store.addComment(
      withExplicitAndBare.id,
      'agent',
      'Related reference: https://github.com/acme/repo/pull/13',
    );
    assert.equal(
      extractPrUrl(store.getCard(withExplicitAndBare.id)!),
      'https://github.com/acme/repo/pull/12',
    );

    const withAgentBareOnly = createTestCard();
    store.addComment(
      withAgentBareOnly.id,
      'agent',
      'Opened https://github.com/acme/repo/pull/21 for review.',
    );
    assert.equal(
      extractPrUrl(store.getCard(withAgentBareOnly.id)!),
      'https://github.com/acme/repo/pull/21',
    );

    const withUserBareOnly = createTestCard();
    store.addComment(
      withUserBareOnly.id,
      'user',
      'Similar to https://github.com/acme/repo/pull/33',
    );
    assert.equal(extractPrUrl(store.getCard(withUserBareOnly.id)!), undefined);
  });

  it('moves merged PR cards to done, backfills prUrl, and batches lookups per repo', async () => {
    const mergedCard = createTestCard({ column: 'pr_review' });
    store.addComment(mergedCard.id, 'agent', 'PR_URL: https://github.com/acme/app/pull/5');

    const openCard = createTestCard({
      column: 'request_ai_update',
      prUrl: 'https://github.com/acme/app/pull/6',
    });

    const runningMergedCard = createTestCard({
      column: 'in_progress',
      prUrl: 'https://github.com/acme/app/pull/7',
      agentStatus: 'running',
    });

    const alreadyDoneCard = createTestCard({
      column: 'done',
      prUrl: 'https://github.com/acme/other/pull/99',
    });

    const cancelledCard = createTestCard({
      column: 'cancelled',
      prUrl: 'https://github.com/acme/app/pull/5',
    });

    const calledRepos: string[] = [];
    const stoppedIds: string[] = [];

    const result = await syncMergedPrs({
      store,
      fetchMerged: async (ownerRepo) => {
        calledRepos.push(ownerRepo);
        return new Set([5, 7]);
      },
      onBeforeMarkDone: (cardId) => {
        stoppedIds.push(cardId);
      },
    });

    assert.deepEqual(calledRepos, ['acme/app']);
    assert.equal(result.checkedRepos, 1);
    assert.deepEqual(result.updatedPrUrlCardIds, [mergedCard.id]);
    assert.deepEqual(result.mergedCardIds.sort(), [mergedCard.id, runningMergedCard.id].sort());
    assert.deepEqual(stoppedIds.sort(), [mergedCard.id, runningMergedCard.id].sort());
    assert.deepEqual(result.errors, []);

    assert.equal(store.getCard(mergedCard.id)?.column, 'done');
    assert.equal(store.getCard(mergedCard.id)?.prUrl, 'https://github.com/acme/app/pull/5');
    assert.equal(store.getCard(mergedCard.id)?.agentStatus, 'idle');
    assert.match(store.getCard(mergedCard.id)?.comments.at(-1)?.text ?? '', /PR #5 is merged/);

    assert.equal(store.getCard(runningMergedCard.id)?.column, 'done');
    assert.equal(store.getCard(runningMergedCard.id)?.agentStatus, 'idle');

    assert.equal(store.getCard(openCard.id)?.column, 'request_ai_update');
    assert.equal(store.getCard(alreadyDoneCard.id)?.column, 'done');
    assert.equal(store.getCard(cancelledCard.id)?.column, 'cancelled');
    assert.equal(store.getCard(cancelledCard.id)?.prStatus, undefined);
  });

  it('ignores cancelled cards during PR sync even when their PR is merged or closed', async () => {
    const cancelledMerged = createTestCard({
      column: 'cancelled',
      prUrl: 'https://github.com/acme/app/pull/81',
    });
    const cancelledClosed = createTestCard({
      column: 'cancelled',
      prUrl: 'https://github.com/acme/app/pull/82',
    });

    const calledRepos: string[] = [];
    const result = await syncMergedPrs({
      store,
      fetchPrStates: async (ownerRepo) => {
        calledRepos.push(ownerRepo);
        return new Map([
          [81, { number: 81, state: 'merged' }],
          [82, { number: 82, state: 'closed' }],
        ]);
      },
    });

    assert.deepEqual(calledRepos, []);
    assert.equal(result.checkedRepos, 0);
    assert.equal(result.trackedPrCards, 0);
    assert.deepEqual(result.mergedCardIds, []);
    assert.deepEqual(result.closedCardIds, []);
    assert.equal(store.getCard(cancelledMerged.id)?.column, 'cancelled');
    assert.equal(store.getCard(cancelledClosed.id)?.column, 'cancelled');
  });

  it('continues syncing other repos when one repo lookup fails', async () => {
    const failingCard = createTestCard({ prUrl: 'https://github.com/acme/failing/pull/1' });
    const okCard = createTestCard({ prUrl: 'https://github.com/acme/ok/pull/2' });

    const result = await syncMergedPrs({
      store,
      fetchMerged: async (ownerRepo) => {
        if (ownerRepo === 'acme/failing') {
          throw new Error('gh auth failed');
        }
        return new Set([2]);
      },
    });

    assert.equal(result.checkedRepos, 2);
    assert.equal(result.errors.length, 1);
    assert.equal(result.errors[0].repo, 'acme/failing');
    assert.match(result.errors[0].message, /gh auth failed/);
    assert.deepEqual(result.mergedCardIds, [okCard.id]);

    assert.equal(store.getCard(failingCard.id)?.column, 'pr_review');
    assert.equal(store.getCard(okCard.id)?.column, 'done');
  });

  it('does not recreate a card deleted while fetchMerged is in flight', async () => {
    const card = createTestCard({ prUrl: 'https://github.com/acme/race/pull/3' });
    const stoppedIds: string[] = [];

    const result = await syncMergedPrs({
      store,
      fetchMerged: async () => {
        store.deleteCard(card.id);
        return new Set([3]);
      },
      onBeforeMarkDone: (cardId) => {
        stoppedIds.push(cardId);
      },
    });

    assert.deepEqual(result.mergedCardIds, []);
    assert.deepEqual(stoppedIds, []);
    assert.equal(store.getCard(card.id), undefined);
  });

  it('counts tracked PR cards and untracked PR Review cards accurately', async () => {
    const tracked = createTestCard({
      column: 'pr_review',
      prUrl: 'https://github.com/acme/app/pull/10',
    });
    const trackedFromComment = createTestCard({ column: 'pr_review' });
    store.addComment(trackedFromComment.id, 'agent', 'PR_URL: https://github.com/acme/app/pull/11');
    createTestCard({ column: 'pr_review' }); // untracked
    createTestCard({ column: 'todo' }); // not in pr_review, not counted as untracked
    createTestCard({ column: 'done', prUrl: 'https://github.com/acme/app/pull/12' });
    createTestCard({ column: 'cancelled', prUrl: 'https://github.com/acme/app/pull/13' });

    assert.deepEqual(countPrTracking(store.getState().cards), {
      trackedPrCards: 2,
      untrackedPrReviewCards: 1,
    });

    const result = await syncMergedPrs({
      store,
      fetchMerged: async () => new Set([10]),
    });

    assert.deepEqual(result.mergedCardIds, [tracked.id]);
    assert.equal(result.trackedPrCards, 1);
    assert.equal(result.untrackedPrReviewCards, 1);
  });

  it('parses GitHub HTTPS/SSH remote URLs and extracts merged PR numbers from git log', () => {
    assert.equal(
      parseGithubRemoteUrl('https://github.com/roylau134/ideas-board.git'),
      'roylau134/ideas-board',
    );
    assert.equal(
      parseGithubRemoteUrl('git@github.com:roylau134/ideas-board.git'),
      'roylau134/ideas-board',
    );
    assert.equal(parseGithubRemoteUrl('https://gitlab.com/acme/repo.git'), null);

    const log = [
      'feat: add live logs (#11)',
      'Merge pull request #9 from roylau134/feat/auto-refresh-state',
      'chore: unrelated commit',
    ].join('\n');
    const merged = extractMergedPrNumbersFromGitLog(log);
    assert.deepEqual(Array.from(merged).sort((a, b) => a - b), [9, 11]);
  });

  it('discovers PR URLs from shorthand PR #N mentions and exact branch mentions in agent comments', async () => {
    const shorthandCard = createTestCard({ column: 'pr_review' });
    store.addComment(shorthandCard.id, 'agent', 'Opened PR #44 for review.');

    const branchCard = createTestCard({ column: 'pr_review' });
    store.addComment(
      branchCard.id,
      'agent',
      'Implemented on branch `feat/auto-move-pr` and pushed.',
    );

    assert.equal(
      extractPrUrl(store.getCard(shorthandCard.id)!, 'acme/ideas-board'),
      'https://github.com/acme/ideas-board/pull/44',
    );
    assert.deepEqual(extractBranchNames(store.getCard(branchCard.id)!), ['feat/auto-move-pr']);

    store.updateConfig({ repoPath: tempDir });
    const result = await syncMergedPrs({
      store,
      detectDefaultRepo: async () => 'acme/ideas-board',
      fetchPrStates: async () =>
        new Map([
          [44, { number: 44, state: 'merged', headRefName: 'feat/shorthand' }],
          [45, { number: 45, state: 'merged', headRefName: 'feat/auto-move-pr' }],
        ]),
    });

    assert.deepEqual(
      result.mergedCardIds.sort(),
      [shorthandCard.id, branchCard.id].sort(),
    );
    assert.equal(store.getCard(shorthandCard.id)?.column, 'done');
    assert.equal(
      store.getCard(shorthandCard.id)?.prUrl,
      'https://github.com/acme/ideas-board/pull/44',
    );
    assert.equal(store.getCard(branchCard.id)?.column, 'done');
    assert.equal(
      store.getCard(branchCard.id)?.prUrl,
      'https://github.com/acme/ideas-board/pull/45',
    );
  });

  it('auto-moves closed unmerged PRs to triage once without fighting manual moves and persists open PR status', async () => {
    const closedCard = createTestCard({
      column: 'pr_review',
      prUrl: 'https://github.com/acme/app/pull/60',
    });
    const conflictCard = createTestCard({
      column: 'pr_review',
      prUrl: 'https://github.com/acme/app/pull/61',
    });

    const first = await syncMergedPrs({
      store,
      fetchPrStates: async () =>
        new Map([
          [60, { number: 60, state: 'closed', headRefName: 'feat/closed' }],
          [
            61,
            {
              number: 61,
              state: 'open',
              mergeable: 'conflicting',
              reviewDecision: 'changes_requested',
              headRefName: 'feat/conflict',
            },
          ],
        ]),
    });

    assert.deepEqual(first.closedCardIds, [closedCard.id]);
    assert.deepEqual(first.statusUpdatedCardIds, [conflictCard.id]);
    assert.equal(store.getCard(closedCard.id)?.column, 'triage');
    assert.equal(store.getCard(closedCard.id)?.prStatus?.state, 'closed');
    assert.match(store.getCard(closedCard.id)?.comments.at(-1)?.text ?? '', /closed without merging/);

    assert.equal(store.getCard(conflictCard.id)?.column, 'pr_review');
    assert.equal(store.getCard(conflictCard.id)?.prStatus?.mergeable, 'conflicting');
    assert.equal(store.getCard(conflictCard.id)?.prStatus?.reviewDecision, 'changes_requested');

    // User manually moves closed card back to pr_review; sync must not fight them for the same closed PR.
    store.updateCard(closedCard.id, { column: 'pr_review' });
    const second = await syncMergedPrs({
      store,
      fetchPrStates: async () =>
        new Map([
          [60, { number: 60, state: 'closed', headRefName: 'feat/closed' }],
          [
            61,
            {
              number: 61,
              state: 'open',
              mergeable: 'conflicting',
              reviewDecision: 'changes_requested',
              headRefName: 'feat/conflict',
            },
          ],
        ]),
    });

    assert.deepEqual(second.closedCardIds, []);
    assert.equal(store.getCard(closedCard.id)?.column, 'pr_review');

    // Replacing prUrl with a different PR clears stale prStatus until next sync.
    store.updateCard(conflictCard.id, { prUrl: 'https://github.com/acme/app/pull/62' });
    assert.equal(store.getCard(conflictCard.id)?.prStatus, undefined);
  });

  it('falls back to local git log merged PR detection when gh fails and still moves merged cards', async () => {
    const stuckCard = createTestCard({
      column: 'pr_review',
      prUrl: 'https://github.com/acme/ideas-board/pull/11',
    });

    const result = await syncMergedPrs({
      store,
      fetchPrStates: async () => {
        throw new Error('gh not authenticated');
      },
      fetchLocalMerged: async () => new Set([11]),
    });

    assert.equal(result.errors.length, 1);
    assert.match(result.errors[0].message, /gh not authenticated/);
    assert.deepEqual(result.mergedCardIds, [stuckCard.id]);
    assert.equal(store.getCard(stuckCard.id)?.column, 'done');
  });

  it('supports single-card targeted sync via cardId option without affecting other cards', async () => {
    const targetCard = createTestCard({
      column: 'pr_review',
      prUrl: 'https://github.com/acme/app/pull/81',
    });
    const otherCard = createTestCard({
      column: 'pr_review',
      prUrl: 'https://github.com/acme/app/pull/82',
    });

    const result = await syncMergedPrs({
      store,
      cardId: targetCard.id,
      fetchPrStates: async () =>
        new Map([
          [81, { number: 81, state: 'merged' }],
          [82, { number: 82, state: 'merged' }],
        ]),
    });

    assert.deepEqual(result.mergedCardIds, [targetCard.id]);
    assert.equal(store.getCard(targetCard.id)?.column, 'done');
    assert.equal(store.getCard(otherCard.id)?.column, 'pr_review');
  });
});

describe('SyncStateTracker and createSyncScheduler', () => {
  beforeEach(() => {
    for (const id of createdCardIds.splice(0)) {
      store.deleteCard(id);
    }
  });

  it('tracks idle -> syncing -> ok transitions, emits updates, and schedules nextSyncAt', async () => {
    let clock = Date.parse('2026-12-28T02:30:00.000Z');
    const tracker = new SyncStateTracker({
      enabled: true,
      intervalMs: 5000,
      now: () => clock,
    });

    const mergedCard = createTestCard({
      column: 'pr_review',
      prUrl: 'https://github.com/acme/app/pull/50',
    });
    createTestCard({ column: 'pr_review' }); // untracked

    const initial = tracker.getStatus(store);
    assert.equal(initial.status, 'idle');
    assert.equal(initial.enabled, true);
    assert.equal(initial.inFlight, false);
    assert.equal(initial.trackedPrCards, 1);
    assert.equal(initial.untrackedPrReviewCards, 1);

    const emitted: Array<{ status: string; inFlight: boolean }> = [];
    const unsub = tracker.subscribe((s) => {
      emitted.push({ status: s.status, inFlight: s.inFlight });
    });

    const result = await tracker.runSync({
      store,
      fetchMerged: async () => {
        clock += 250;
        return new Set([50]);
      },
    });
    unsub();

    assert.deepEqual(result.mergedCardIds, [mergedCard.id]);
    assert.deepEqual(emitted, [
      { status: 'syncing', inFlight: true },
      { status: 'ok', inFlight: false },
    ]);

    const afterStatus = tracker.getStatus(store);
    assert.equal(afterStatus.status, 'ok');
    assert.equal(afterStatus.inFlight, false);
    assert.equal(afterStatus.checkedRepos, 1);
    assert.equal(afterStatus.trackedPrCards, 0);
    assert.equal(afterStatus.untrackedPrReviewCards, 1);
    assert.equal(afterStatus.lastMergedCount, 1);
    assert.deepEqual(afterStatus.lastMergedCardIds, [mergedCard.id]);
    assert.equal(afterStatus.lastStartedAt, '2026-12-28T02:30:00.000Z');
    assert.equal(afterStatus.lastCompletedAt, '2026-12-28T02:30:00.250Z');
    assert.equal(afterStatus.nextSyncAt, '2026-12-28T02:30:05.250Z');
    assert.deepEqual(afterStatus.errors, []);
  });

  it('transitions to error status on repo fetch failure and deduplicates concurrent runs', async () => {
    const tracker = new SyncStateTracker({ enabled: true, intervalMs: 5000 });
    createTestCard({
      column: 'pr_review',
      prUrl: 'https://github.com/acme/broken/pull/9',
    });

    let fetchCalls = 0;
    let releaseFetch!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseFetch = resolve;
    });

    const first = tracker.runSync({
      store,
      fetchMerged: async () => {
        fetchCalls += 1;
        await gate;
        throw new Error('gh not logged in');
      },
    });
    const second = tracker.runSync({
      store,
      fetchMerged: async () => {
        fetchCalls += 1;
        return new Set();
      },
    });

    assert.equal(tracker.getStatus(store).inFlight, true);
    assert.equal(tracker.getStatus(store).status, 'syncing');

    releaseFetch();
    const [r1, r2] = await Promise.all([first, second]);
    assert.equal(fetchCalls, 1);
    assert.deepEqual(r1, r2);

    const finalStatus = tracker.getStatus(store);
    assert.equal(finalStatus.inFlight, false);
    assert.equal(finalStatus.status, 'error');
    assert.equal(finalStatus.errors.length, 1);
    assert.equal(finalStatus.errors[0].repo, 'acme/broken');
    assert.match(finalStatus.errors[0].message, /gh not logged in/);
  });

  it('supports disabled and enabled modes in createSyncScheduler and stops cleanly', async () => {
    const disabledTracker = new SyncStateTracker();
    const disabledScheduler = createSyncScheduler({
      intervalMs: 0,
      tracker: disabledTracker,
      syncOptions: { store },
    });
    assert.equal(disabledTracker.getStatus(store).enabled, false);
    assert.equal(disabledTracker.getStatus(store).status, 'disabled');
    disabledScheduler.stop();

    const activeTracker = new SyncStateTracker();
    let ticks = 0;
    const scheduler = createSyncScheduler({
      intervalMs: 40,
      initialDelayMs: 0,
      tracker: activeTracker,
      syncOptions: {
        store,
        fetchMerged: async () => new Set(),
      },
    });

    const unsub = activeTracker.subscribe((s) => {
      if (s.status === 'ok') ticks += 1;
    });

    const deadline = Date.now() + 1000;
    while (ticks < 2 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 15));
    }

    scheduler.stop();
    unsub();

    assert.ok(ticks >= 2, `expected at least 2 sync cycles, got ${ticks}`);
    assert.equal(activeTracker.getStatus(store).enabled, false);
    assert.equal(activeTracker.getStatus(store).nextSyncAt, null);
  });
});

after(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});
