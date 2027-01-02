import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, it } from 'node:test';

import type { Card } from '../../shared/types.js';

const tempDir = fs.mkdtempSync(
  path.join(os.tmpdir(), 'ideas-board-pr-sync-test-'),
);
process.env.IDEAS_BOARD_DATA_FILE = path.join(tempDir, 'state.json');

const { store } = await import('../store.js');
const { countPrTracking, extractPrUrl, syncMergedPrs } =
  await import('./pr-sync.js');

const createdCardIds: string[] = [];

const createTestCard = (overrides?: {
  column?: Card['column'];
  prUrl?: string;
  agentStatus?: Card['agentStatus'];
}) => {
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
};

describe('PR merge sync engine', () => {
  beforeEach(() => {
    createdCardIds.splice(0).forEach((id) => {
      store.deleteCard(id);
    });
  });

  it('moves merged PR cards to done, backfills prUrl, and batches lookups per repo', async () => {
    const mergedCard = createTestCard({ column: 'pr_review' });
    store.addComment(
      mergedCard.id,
      'agent',
      'PR_URL: https://github.com/acme/app/pull/5',
    );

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
    assert.deepEqual(
      result.mergedCardIds.sort(),
      [mergedCard.id, runningMergedCard.id].sort(),
    );
    assert.deepEqual(
      stoppedIds.sort(),
      [mergedCard.id, runningMergedCard.id].sort(),
    );
    assert.deepEqual(result.errors, []);

    assert.equal(store.getCard(mergedCard.id)?.column, 'done');
    assert.equal(
      store.getCard(mergedCard.id)?.prUrl,
      'https://github.com/acme/app/pull/5',
    );
    assert.equal(store.getCard(mergedCard.id)?.agentStatus, 'idle');
    assert.match(
      store.getCard(mergedCard.id)?.comments.at(-1)?.text ?? '',
      /PR #5 is merged/,
    );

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
    const failingCard = createTestCard({
      prUrl: 'https://github.com/acme/failing/pull/1',
    });
    const okCard = createTestCard({
      prUrl: 'https://github.com/acme/ok/pull/2',
    });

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
    const card = createTestCard({
      prUrl: 'https://github.com/acme/race/pull/3',
    });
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

  it('updates tracked and untracked PR Review counts after syncing merged cards', async () => {
    const tracked = createTestCard({
      column: 'pr_review',
      prUrl: 'https://github.com/acme/app/pull/10',
    });
    const trackedFromComment = createTestCard({ column: 'pr_review' });
    store.addComment(
      trackedFromComment.id,
      'agent',
      'PR_URL: https://github.com/acme/app/pull/11',
    );
    createTestCard({ column: 'pr_review' });
    createTestCard({ column: 'todo' });
    createTestCard({
      column: 'done',
      prUrl: 'https://github.com/acme/app/pull/12',
    });
    createTestCard({
      column: 'cancelled',
      prUrl: 'https://github.com/acme/app/pull/13',
    });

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

    store.updateConfig({ repoPath: tempDir });
    const result = await syncMergedPrs({
      store,
      detectDefaultRepo: async () => 'acme/ideas-board',
      fetchPrStates: async () =>
        new Map([
          [44, { number: 44, state: 'merged', headRefName: 'feat/shorthand' }],
          [
            45,
            { number: 45, state: 'merged', headRefName: 'feat/auto-move-pr' },
          ],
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
    assert.match(
      store.getCard(closedCard.id)?.comments.at(-1)?.text ?? '',
      /closed without merging/,
    );

    assert.equal(store.getCard(conflictCard.id)?.column, 'pr_review');
    assert.equal(
      store.getCard(conflictCard.id)?.prStatus?.mergeable,
      'conflicting',
    );
    assert.equal(
      store.getCard(conflictCard.id)?.prStatus?.reviewDecision,
      'changes_requested',
    );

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

    store.updateCard(conflictCard.id, {
      prUrl: 'https://github.com/acme/app/pull/62',
    });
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

  it('does not backfill or auto-move a card when a merged reference PR is echoed by the agent', async () => {
    const card = store.createCard({
      title: 'Card with reference PR',
      description: 'Use https://github.com/acme/app/pull/42 as reference.',
      column: 'pr_review',
    });
    createdCardIds.push(card.id);
    store.addComment(
      card.id,
      'user',
      'Also see https://github.com/acme/app/pull/43',
    );
    store.addComment(
      card.id,
      'agent',
      'Reviewed https://github.com/acme/app/pull/42 and https://github.com/acme/app/pull/43 while working.',
    );

    const calledRepos: string[] = [];
    const result = await syncMergedPrs({
      store,
      fetchPrStates: async (ownerRepo) => {
        calledRepos.push(ownerRepo);
        return new Map([
          [42, { number: 42, state: 'merged' }],
          [43, { number: 43, state: 'merged' }],
        ]);
      },
    });

    assert.deepEqual(calledRepos, []);
    assert.deepEqual(result.mergedCardIds, []);
    assert.deepEqual(result.updatedPrUrlCardIds, []);
    assert.equal(store.getCard(card.id)?.column, 'pr_review');
    assert.equal(store.getCard(card.id)?.prUrl, undefined);
  });

  it('does not auto-move pre-implementation cards (triage, todo, plan_review) even if prUrl is merged', async () => {
    const triageCard = createTestCard({
      column: 'triage',
      prUrl: 'https://github.com/acme/app/pull/91',
    });
    const todoCard = createTestCard({
      column: 'todo',
      prUrl: 'https://github.com/acme/app/pull/92',
    });
    const planReviewCard = createTestCard({
      column: 'plan_review',
      prUrl: 'https://github.com/acme/app/pull/93',
    });

    const calledRepos: string[] = [];
    const result = await syncMergedPrs({
      store,
      fetchPrStates: async (ownerRepo) => {
        calledRepos.push(ownerRepo);
        return new Map([
          [91, { number: 91, state: 'merged' }],
          [92, { number: 92, state: 'merged' }],
          [93, { number: 93, state: 'merged' }],
        ]);
      },
    });

    assert.deepEqual(calledRepos, []);
    assert.equal(result.checkedRepos, 0);
    assert.equal(result.trackedPrCards, 0);
    assert.deepEqual(result.mergedCardIds, []);
    assert.equal(store.getCard(triageCard.id)?.column, 'triage');
    assert.equal(store.getCard(todoCard.id)?.column, 'todo');
    assert.equal(store.getCard(planReviewCard.id)?.column, 'plan_review');
  });

  it('clears stale mismatched prUrl and prStatus without querying the foreign repo', async () => {
    const staleCard = createTestCard({
      column: 'in_progress',
      prUrl: 'https://github.com/acme/app/pull/11',
    });
    store.updateCard(staleCard.id, {
      prStatus: {
        number: 11,
        state: 'open',
        checkedAt: '2027-01-01T00:00:00.000Z',
      },
    });

    const replaceableCard = createTestCard({
      column: 'pr_review',
      prUrl: 'https://github.com/acme/app/pull/11',
    });
    store.addComment(
      replaceableCard.id,
      'agent',
      'PR_URL: https://github.com/roylau134/ideas-board/pull/71',
    );

    const branchDiscoveryCard = createTestCard({
      column: 'pr_review',
      prUrl: 'https://github.com/acme/app/pull/11',
    });
    store.addComment(
      branchDiscoveryCard.id,
      'agent',
      'Pushed changes on branch `fix/idea-71-real-pr`.',
    );

    store.updateConfig({
      repoPath: tempDir,
      repos: [
        { id: 'default', name: 'ideas-board', path: tempDir, prompt: '' },
      ],
      defaultRepoId: 'default',
    });

    const calledRepos: string[] = [];
    const result = await syncMergedPrs({
      store,
      detectDefaultRepo: async () => 'roylau134/ideas-board',
      fetchPrStates: async (ownerRepo) => {
        calledRepos.push(ownerRepo);
        return new Map([
          [71, { number: 71, state: 'open', headRefName: 'fix/idea-71' }],
          [
            72,
            { number: 72, state: 'open', headRefName: 'fix/idea-71-real-pr' },
          ],
        ]);
      },
    });

    assert.deepEqual(calledRepos, ['roylau134/ideas-board']);
    assert.deepEqual(result.errors, []);
    assert.equal(store.getCard(staleCard.id)?.prUrl, undefined);
    assert.equal(store.getCard(staleCard.id)?.prStatus, undefined);
    assert.ok(result.updatedPrUrlCardIds.includes(staleCard.id));

    assert.equal(
      store.getCard(replaceableCard.id)?.prUrl,
      'https://github.com/roylau134/ideas-board/pull/71',
    );
    assert.equal(
      store.getCard(branchDiscoveryCard.id)?.prUrl,
      'https://github.com/roylau134/ideas-board/pull/72',
    );
    assert.equal(result.trackedPrCards, 2);
    assert.equal(result.untrackedPrReviewCards, 0);
  });

  it('validates each card against its own configured repo in multi-repo boards', async () => {
    const repoAPath = path.join(tempDir, 'repo-a');
    const repoBPath = path.join(tempDir, 'repo-b');
    store.updateConfig({
      repoPath: repoAPath,
      repos: [
        { id: 'repo-a', name: 'Repo A', path: repoAPath, prompt: '' },
        { id: 'repo-b', name: 'Repo B', path: repoBPath, prompt: '' },
      ],
      defaultRepoId: 'repo-a',
    });

    const cardA = createTestCard({
      column: 'pr_review',
      prUrl: 'https://github.com/org/repo-a/pull/10',
    });
    store.updateCard(cardA.id, { repoId: 'repo-a' });

    const cardB = createTestCard({
      column: 'pr_review',
      prUrl: 'https://github.com/org/repo-b/pull/20',
    });
    store.updateCard(cardB.id, { repoId: 'repo-b' });

    const cardBMismatch = createTestCard({
      column: 'in_progress',
      prUrl: 'https://github.com/acme/app/pull/11',
    });
    store.updateCard(cardBMismatch.id, { repoId: 'repo-b' });

    const calledRepos: string[] = [];
    const result = await syncMergedPrs({
      store,
      detectDefaultRepo: async (repoPath) => {
        if (repoPath === repoAPath) return 'org/repo-a';
        if (repoPath === repoBPath) return 'org/repo-b';
        return null;
      },
      fetchPrStates: async (ownerRepo) => {
        calledRepos.push(ownerRepo);
        if (ownerRepo === 'org/repo-a') {
          return new Map([[10, { number: 10, state: 'open' }]]);
        }
        return new Map([[20, { number: 20, state: 'open' }]]);
      },
    });

    assert.deepEqual(calledRepos.sort(), ['org/repo-a', 'org/repo-b']);
    assert.deepEqual(result.errors, []);
    assert.equal(
      store.getCard(cardA.id)?.prUrl,
      'https://github.com/org/repo-a/pull/10',
    );
    assert.equal(
      store.getCard(cardB.id)?.prUrl,
      'https://github.com/org/repo-b/pull/20',
    );
    assert.equal(store.getCard(cardBMismatch.id)?.prUrl, undefined);
    assert.equal(result.trackedPrCards, 2);
    assert.equal(result.untrackedPrReviewCards, 0);
  });
});

after(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});
