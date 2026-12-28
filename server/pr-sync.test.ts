/**
 * System Diagram (Merged PR Auto-Sync & Backfill)
 *
 *   [5s Timer / POST /api/sync]
 *               |
 *               v
 *         syncMergedPrs() (server/pr-sync.ts)
 *               |
 *               +--> For EVERY card (including `done`):
 *               |      extractPrUrl() -> backfill/normalize card.prUrl in Store
 *               |
 *               +--> For non-`done` cards with GitHub PR URLs:
 *                      group by owner/repo -> fetchMerged() (`gh pr list --state merged`)
 *                      -> if merged: onBeforeMarkDone() -> move to `done` (preserving prUrl)
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, it } from 'node:test';
import { AUTO_REFRESH_INTERVAL_MS, type Card } from '../src/types.js';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-board-pr-sync-test-'));
process.env.IDEAS_BOARD_DATA_FILE = path.join(tempDir, 'state.json');

const { store } = await import('./store.js');
const { extractPrUrl, parseGithubPrUrl, syncMergedPrs } = await import('./pr-sync.js');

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

  after(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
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

  it('backfills prUrl for done cards and preserves non-GitHub prUrl without querying GitHub', async () => {
    const doneMissingPr = createTestCard({ column: 'done' });
    store.addComment(doneMissingPr.id, 'agent', 'PR_URL: https://github.com/acme/done-repo/pull/55');

    const gitlabCard = createTestCard({
      column: 'pr_review',
      prUrl: 'https://gitlab.com/acme/app/-/merge_requests/14',
    });

    const calledRepos: string[] = [];
    const result = await syncMergedPrs({
      store,
      fetchMerged: async (ownerRepo) => {
        calledRepos.push(ownerRepo);
        return new Set();
      },
    });

    assert.deepEqual(calledRepos, []);
    assert.equal(result.checkedRepos, 0);
    assert.deepEqual(result.updatedPrUrlCardIds, [doneMissingPr.id]);
    assert.equal(
      store.getCard(doneMissingPr.id)?.prUrl,
      'https://github.com/acme/done-repo/pull/55',
    );
    assert.equal(
      store.getCard(gitlabCard.id)?.prUrl,
      'https://gitlab.com/acme/app/-/merge_requests/14',
    );
  });
});
