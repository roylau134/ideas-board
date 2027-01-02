import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, it } from 'node:test';

import { AUTO_REFRESH_INTERVAL_MS, type Card } from '../../../shared/types.js';

const tempDir = fs.mkdtempSync(
  path.join(os.tmpdir(), 'ideas-board-pr-tracker-test-'),
);
process.env.IDEAS_BOARD_DATA_FILE = path.join(tempDir, 'state.json');

const { store } = await import('../../store.js');
const { createSyncScheduler, SyncStateTracker } = await import('./tracker.js');

const createdCardIds: string[] = [];

const createTestCard = (overrides?: {
  column?: Card['column'];
  prUrl?: string;
}) => {
  const card = store.createCard({
    title: 'PR tracker test card',
    description: 'desc',
    column: overrides?.column ?? 'pr_review',
  });
  if (overrides?.prUrl) {
    store.updateCard(card.id, { prUrl: overrides.prUrl });
  }
  createdCardIds.push(card.id);
  return store.getCard(card.id)!;
};

describe('SyncStateTracker and createSyncScheduler', () => {
  beforeEach(() => {
    createdCardIds.splice(0).forEach((id) => {
      store.deleteCard(id);
    });
  });

  it('defaults SyncStateTracker intervalMs to 30 seconds', () => {
    assert.equal(AUTO_REFRESH_INTERVAL_MS, 30_000);
    const defaultTracker = new SyncStateTracker({ enabled: true });
    assert.equal(defaultTracker.getStatus().intervalMs, 30_000);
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
    createTestCard({ column: 'pr_review' });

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
