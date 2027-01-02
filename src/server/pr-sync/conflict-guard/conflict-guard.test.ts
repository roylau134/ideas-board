import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, it } from 'node:test';

const tempDir = fs.mkdtempSync(
  path.join(os.tmpdir(), 'ideas-board-conflict-guard-test-'),
);
const tempDataFile = path.join(tempDir, 'board-data.json');
process.env.IDEAS_BOARD_DATA_FILE = tempDataFile;

const { store } = await import('../../store.js');
const { syncMergedPrs } = await import('../engine.js');
const { createPrConflictGuard } = await import('./conflict-guard.js');

const resetBoard = () => {
  store.getState().cards.forEach((card) => {
    store.deleteCard(card.id);
  });
};

const createPrCard = (
  title: string,
  prUrl: string,
  column: 'pr_review' | 'todo' = 'pr_review',
) => {
  const card = store.createCard({ title, column });
  store.updateCard(card.id, { prUrl });
  return card;
};

describe('createPrConflictGuard', () => {
  beforeEach(() => {
    resetBoard();
  });

  after(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('checks the PR link and does not ping the agent when PR is mergeable', async () => {
    const card = createPrCard(
      'Clean PR',
      'https://github.com/org/repo/pull/40',
    );

    const triggered: string[] = [];
    const guard = createPrConflictGuard({
      store,
      runSync: (cardId) =>
        syncMergedPrs({
          store,
          cardId,
          fetchPrStates: async () =>
            new Map([
              [40, { number: 40, state: 'open', mergeable: 'mergeable' }],
            ]),
        }),
      triggerResolveConflict: (cardId) => {
        triggered.push(cardId);
      },
    });

    const outcome = await guard.handleCardReadyForReview(card.id);
    assert.equal(outcome, 'checked_clean');
    assert.deepEqual(triggered, []);
    assert.equal(store.getCard(card.id)?.prStatus?.mergeable, 'mergeable');
  });

  it('detects merge conflicts on the PR and automatically pings the agent to resolve them', async () => {
    const card = createPrCard(
      'Conflicting PR',
      'https://github.com/org/repo/pull/41',
    );

    const triggered: string[] = [];
    const guard = createPrConflictGuard({
      store,
      runSync: (cardId) =>
        syncMergedPrs({
          store,
          cardId,
          fetchPrStates: async () =>
            new Map([
              [41, { number: 41, state: 'open', mergeable: 'conflicting' }],
            ]),
        }),
      triggerResolveConflict: (cardId) => {
        triggered.push(cardId);
      },
    });

    const outcome = await guard.handleCardReadyForReview(card.id);
    assert.equal(outcome, 'triggered_resolve');
    assert.deepEqual(triggered, [card.id]);

    const updated = store.getCard(card.id);
    assert.equal(updated?.prStatus?.mergeable, 'conflicting');
    assert.match(
      updated?.comments.at(-1)?.text ?? '',
      /Merge conflicts detected on PR #41.*Automatically pinging the agent/,
    );
  });

  it('stops after maxAutoRetries to avoid infinite loops and resets after a clean check', async () => {
    const card = createPrCard(
      'Persistent conflict PR',
      'https://github.com/org/repo/pull/42',
    );

    let currentMergeable: 'conflicting' | 'mergeable' = 'conflicting';
    const triggered: string[] = [];
    const guard = createPrConflictGuard({
      store,
      maxAutoRetries: 1,
      runSync: (cardId) =>
        syncMergedPrs({
          store,
          cardId,
          fetchPrStates: async () =>
            new Map([
              [42, { number: 42, state: 'open', mergeable: currentMergeable }],
            ]),
        }),
      triggerResolveConflict: (cardId) => {
        triggered.push(cardId);
      },
    });

    // First conflict triggers auto-resolve
    assert.equal(
      await guard.handleCardReadyForReview(card.id),
      'triggered_resolve',
    );
    assert.equal(triggered.length, 1);

    // Still conflicting after retry -> stops and warns user
    assert.equal(
      await guard.handleCardReadyForReview(card.id),
      'retry_limit_reached',
    );
    assert.equal(triggered.length, 1);
    assert.match(
      store.getCard(card.id)?.comments.at(-1)?.text ?? '',
      /still has merge conflicts after automatic conflict resolution/,
    );

    // Once resolved cleanly, retry counter resets so a future conflict can be auto-resolved
    currentMergeable = 'mergeable';
    assert.equal(
      await guard.handleCardReadyForReview(card.id),
      'checked_clean',
    );

    currentMergeable = 'conflicting';
    assert.equal(
      await guard.handleCardReadyForReview(card.id),
      'triggered_resolve',
    );
    assert.equal(triggered.length, 2);
  });

  it('skips non-pr_review cards, merged PRs, running agents, and sync errors gracefully', async () => {
    const todoCard = store.createCard({ title: 'Todo card', column: 'todo' });
    const mergedCard = createPrCard(
      'Merged PR',
      'https://github.com/org/repo/pull/43',
    );
    const runningCard = createPrCard(
      'Running card',
      'https://github.com/org/repo/pull/44',
    );
    store.updateCard(runningCard.id, { agentStatus: 'running' });

    const triggered: string[] = [];
    const guard = createPrConflictGuard({
      store,
      runSync: (cardId) =>
        syncMergedPrs({
          store,
          cardId,
          fetchPrStates: async () =>
            new Map([
              [43, { number: 43, state: 'merged' }],
              [44, { number: 44, state: 'open', mergeable: 'conflicting' }],
            ]),
        }),
      triggerResolveConflict: (cardId) => {
        triggered.push(cardId);
      },
    });

    assert.equal(await guard.handleCardReadyForReview(todoCard.id), 'skipped');
    assert.equal(
      await guard.handleCardReadyForReview(mergedCard.id),
      'skipped',
    );
    assert.equal(store.getCard(mergedCard.id)?.column, 'done');
    assert.equal(
      await guard.handleCardReadyForReview(runningCard.id),
      'skipped',
    );
    assert.equal(triggered.length, 0);

    const errorGuard = createPrConflictGuard({
      store,
      runSync: async () => {
        throw new Error('gh failed');
      },
      triggerResolveConflict: (cardId) => {
        triggered.push(cardId);
      },
    });
    const prCard = createPrCard(
      'Sync error PR',
      'https://github.com/org/repo/pull/45',
    );
    assert.equal(
      await errorGuard.handleCardReadyForReview(prCard.id),
      'skipped',
    );
    assert.deepEqual(triggered, []);
  });
});
