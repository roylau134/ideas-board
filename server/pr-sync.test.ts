import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, it } from 'node:test';
import { AUTO_REFRESH_INTERVAL_MS, type Card } from '../src/types.js';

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

  it('parses GitHub HTTPS and SSH remote URLs and extracts merged PR numbers from git logs', () => {
    assert.equal(parseGithubRemoteUrl('https://github.com/acme/ideas-board.git'), 'acme/ideas-board');
    assert.equal(parseGithubRemoteUrl('https://github.com/acme/ideas-board/'), 'acme/ideas-board');
    assert.equal(parseGithubRemoteUrl('git@github.com:acme/ideas-board.git'), 'acme/ideas-board');
    assert.equal(parseGithubRemoteUrl('ssh://git@github.com/acme/ideas-board.git'), 'acme/ideas-board');
    assert.equal(parseGithubRemoteUrl('https://gitlab.com/acme/ideas-board.git'), null);
    assert.equal(parseGithubRemoteUrl('   '), null);

    const gitLog = [
      'feat: add auto sync (#12)',
      'Merge pull request #13 from acme/fix-ui',
      'chore: bump deps',
      'fix: typo (#0)',
    ].join('\n');
    assert.deepEqual(Array.from(extractMergedPrNumbersFromGitLog(gitLog)).sort((a, b) => a - b), [
      12, 13,
    ]);
  });

  it('extracts shorthand PR numbers against defaultRepo and discovers branch mentions from agent comments', () => {
    const shorthandCard = createTestCard({ column: 'pr_review' });
    store.addComment(shorthandCard.id, 'agent', 'Opened PR #44 for review.');
    assert.equal(extractPrUrl(store.getCard(shorthandCard.id)!), undefined);
    assert.equal(
      extractPrUrl(store.getCard(shorthandCard.id)!, 'acme/ideas-board'),
      'https://github.com/acme/ideas-board/pull/44',
    );

    const branchCard = createTestCard({ column: 'pr_review' });
    store.addComment(branchCard.id, 'user', 'Ignore user branch `feat/user-ignored`');
    store.addComment(
      branchCard.id,
      'agent',
      'Implemented on branch `feat/auto-move-cards`, based on `origin/main`.',
    );
    assert.deepEqual(extractBranchNames(store.getCard(branchCard.id)!), ['feat/auto-move-cards']);
  });

  it('auto-moves closed PR Review cards to triage once and updates live prStatus for open PRs', async () => {
    const closedCard = createTestCard({
      column: 'pr_review',
      prUrl: 'https://github.com/acme/app/pull/20',
    });
    const conflictingCard = createTestCard({
      column: 'pr_review',
      prUrl: 'https://github.com/acme/app/pull/21',
    });
    const approvedCard = createTestCard({
      column: 'pr_review',
      prUrl: 'https://github.com/acme/app/pull/22',
    });

    const closedStoppedIds: string[] = [];
    const fetchPrStates = async () =>
      new Map([
        [20, { number: 20, state: 'closed' as const, headRefName: 'feat/abandoned' }],
        [
          21,
          {
            number: 21,
            state: 'open' as const,
            mergeable: 'conflicting' as const,
            headRefName: 'fix/conflict',
          },
        ],
        [
          22,
          {
            number: 22,
            state: 'open' as const,
            mergeable: 'mergeable' as const,
            reviewDecision: 'approved' as const,
            headRefName: 'feat/ready',
          },
        ],
      ]);

    const first = await syncMergedPrs({
      store,
      fetchPrStates,
      onBeforeMarkClosed: (cardId) => closedStoppedIds.push(cardId),
    });

    assert.deepEqual(first.closedCardIds, [closedCard.id]);
    assert.deepEqual(closedStoppedIds, [closedCard.id]);
    assert.deepEqual(first.statusUpdatedCardIds.sort(), [approvedCard.id, conflictingCard.id].sort());
    assert.equal(store.getCard(closedCard.id)?.column, 'triage');
    assert.equal(store.getCard(closedCard.id)?.prStatus?.state, 'closed');
    assert.match(store.getCard(closedCard.id)?.comments.at(-1)?.text ?? '', /PR #20 was closed/);

    assert.equal(store.getCard(conflictingCard.id)?.column, 'pr_review');
    assert.equal(store.getCard(conflictingCard.id)?.prStatus?.mergeable, 'conflicting');

    assert.equal(store.getCard(approvedCard.id)?.column, 'pr_review');
    assert.equal(store.getCard(approvedCard.id)?.prStatus?.reviewDecision, 'approved');

    // If user manually moves the closed card back to pr_review, sync must not auto-move it in a loop.
    store.updateCard(closedCard.id, { column: 'pr_review' });
    const second = await syncMergedPrs({ store, fetchPrStates });
    assert.deepEqual(second.closedCardIds, []);
    assert.deepEqual(second.statusUpdatedCardIds, []);
    assert.equal(store.getCard(closedCard.id)?.column, 'pr_review');
  });

  it('discovers untracked PR Review card via branch name, backfills prUrl, and auto-moves if merged', async () => {
    const branchCard = createTestCard({ column: 'pr_review' });
    store.addComment(branchCard.id, 'agent', 'Pushed changes to branch `feat/untracked-pr`.');
    const prevRepo = store.getState().config.repoPath;
    store.updateConfig({ repoPath: tempDir });

    try {
      const result = await syncMergedPrs({
        store,
        detectDefaultRepo: async () => 'acme/ideas-board',
        fetchPrStates: async () =>
          new Map([
            [
              88,
              {
                number: 88,
                state: 'merged' as const,
                headRefName: 'feat/untracked-pr',
              },
            ],
          ]),
      });

      assert.deepEqual(result.updatedPrUrlCardIds, [branchCard.id]);
      assert.deepEqual(result.mergedCardIds, [branchCard.id]);
      const updated = store.getCard(branchCard.id);
      assert.equal(updated?.column, 'done');
      assert.equal(updated?.prUrl, 'https://github.com/acme/ideas-board/pull/88');
      assert.equal(updated?.prStatus?.state, 'merged');
    } finally {
      store.updateConfig({ repoPath: prevRepo });
    }
  });

  it('falls back to local git merged PR detection when gh fails and supports single-card sync', async () => {
    const mergedCard = createTestCard({
      column: 'pr_review',
      prUrl: 'https://github.com/acme/local/pull/31',
    });
    const otherMergedCard = createTestCard({
      column: 'pr_review',
      prUrl: 'https://github.com/acme/local/pull/32',
    });
    const prevRepo = store.getState().config.repoPath;
    store.updateConfig({ repoPath: tempDir });

    try {
      const singleResult = await syncMergedPrs({
        store,
        cardId: mergedCard.id,
        detectDefaultRepo: async () => 'acme/local',
        fetchPrStates: async () => {
          throw new Error('gh offline');
        },
        fetchLocalMerged: async () => new Set([31, 32]),
      });

      assert.equal(singleResult.errors.length, 1);
      assert.deepEqual(singleResult.mergedCardIds, [mergedCard.id]);
      assert.equal(store.getCard(mergedCard.id)?.column, 'done');
      assert.equal(store.getCard(otherMergedCard.id)?.column, 'pr_review');
    } finally {
      store.updateConfig({ repoPath: prevRepo });
    }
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

  it('tracks lastClosedCount and keeps inFlight true across overlapping full and single-card syncs', async () => {
    const tracker = new SyncStateTracker({ enabled: true, intervalMs: 5000 });
    const closedCard = createTestCard({
      column: 'pr_review',
      prUrl: 'https://github.com/acme/app/pull/60',
    });
    const openCard = createTestCard({
      column: 'pr_review',
      prUrl: 'https://github.com/acme/app/pull/61',
    });

    let releaseFull!: () => void;
    const fullGate = new Promise<void>((r) => {
      releaseFull = r;
    });

    const fullRun = tracker.runSync({
      store,
      fetchPrStates: async () => {
        await fullGate;
        return new Map([
          [60, { number: 60, state: 'closed' as const }],
          [61, { number: 61, state: 'open' as const }],
        ]);
      },
    });

    const singleRun = tracker.runSync({
      store,
      cardId: openCard.id,
      fetchPrStates: async () => new Map([[61, { number: 61, state: 'open' as const }]]),
    });

    await singleRun;
    assert.equal(tracker.getStatus(store).inFlight, true);
    assert.equal(tracker.getStatus(store).status, 'syncing');

    releaseFull();
    await fullRun;

    const finalStatus = tracker.getStatus(store);
    assert.equal(finalStatus.inFlight, false);
    assert.equal(finalStatus.status, 'ok');
    assert.equal(finalStatus.lastClosedCount, 1);
    assert.deepEqual(finalStatus.lastClosedCardIds, [closedCard.id]);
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
