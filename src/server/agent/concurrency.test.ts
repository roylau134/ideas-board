import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, it, mock } from 'node:test';

import {
  DEFAULT_MAX_CONCURRENT_CARDS,
  normalizeMaxConcurrentCards,
  type ColumnId,
} from '../../shared/types.js';

const tempDir = fs.mkdtempSync(
  path.join(os.tmpdir(), 'ideas-board-concurrency-test-'),
);
process.env.IDEAS_BOARD_DATA_FILE = path.join(tempDir, 'state.json');

const { store } = await import('../store.js');
const {
  cancelScheduledCard,
  drainQueue,
  isCardQueued,
  isCardRunning,
  pauseAutoPickup,
  runAgentForCard,
  scheduleCardIfEligible,
  stopAgentForCard,
  waitForActiveRun,
} = await import('./agent.js');

const createdCardIds: string[] = [];
const workerScript = path.join(tempDir, 'worker.cjs');
const startedLog = path.join(tempDir, 'started.log');

const createTestCard = (column: ColumnId = 'todo', title = 'Test card') => {
  const card = store.createCard({ title, description: 'desc', column });
  createdCardIds.push(card.id);
  return store.getCard(card.id)!;
};

const waitFor = async (
  predicate: () => boolean,
  label: string,
  timeoutMs = 6000,
): Promise<void> => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 15));
  }
  throw new Error(`Timed out waiting for: ${label}`);
};

const releaseCard = (title: string): void => {
  fs.writeFileSync(path.join(tempDir, `${title}.release`), 'ok', 'utf8');
};

const readStartedOrder = (): string[] => {
  if (!fs.existsSync(startedLog)) return [];
  return fs.readFileSync(startedLog, 'utf8').trim().split('\n').filter(Boolean);
};

describe('maxConcurrentCards setting and FIFO waiting queue', () => {
  beforeEach(async () => {
    await Promise.all(
      createdCardIds.splice(0).map(async (id) => {
        stopAgentForCard(id);
        const pending = waitForActiveRun(id);
        if (pending) {
          await pending;
        }
        store.deleteCard(id);
      }),
    );
    fs.readdirSync(tempDir).forEach((entry) => {
      if (entry.endsWith('.release') || entry === 'started.log') {
        fs.rmSync(path.join(tempDir, entry), { force: true });
      }
    });
    fs.writeFileSync(
      workerScript,
      `
const fs = require('node:fs');
const path = require('node:path');
const prompt = process.argv[2] || '';
const match = prompt.match(/Task Title:\\s*(.+)/);
const name = (match ? match[1] : 'unknown').trim();
const dir = __dirname;
fs.appendFileSync(path.join(dir, 'started.log'), name + '\\n');
const releaseFile = path.join(dir, name + '.release');
const deadline = Date.now() + 8000;
const timer = setInterval(() => {
  if (fs.existsSync(releaseFile) || Date.now() > deadline) {
    clearInterval(timer);
    process.exit(0);
  }
}, 15);
`,
      'utf8',
    );
    store.updateConfig({
      repoPath: tempDir,
      repoPrompt: '',
      agentCommand: `node ${workerScript}`,
      requirePlanApproval: false,
      autoPickDelaySec: 5,
      autoPickupPaused: false,
      maxConcurrentCards: DEFAULT_MAX_CONCURRENT_CARDS,
    });
  });

  after(async () => {
    await Promise.all(
      createdCardIds.splice(0).map(async (id) => {
        stopAgentForCard(id);
        const pending = waitForActiveRun(id);
        if (pending) {
          await pending;
        }
      }),
    );
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('defaults maxConcurrentCards to 2 and normalizes invalid values', () => {
    assert.equal(DEFAULT_MAX_CONCURRENT_CARDS, 2);
    assert.equal(store.getState().config.maxConcurrentCards, 2);

    assert.equal(normalizeMaxConcurrentCards(undefined), 2);
    assert.equal(normalizeMaxConcurrentCards(null), 2);
    assert.equal(normalizeMaxConcurrentCards(true), 2);
    assert.equal(normalizeMaxConcurrentCards(''), 2);
    assert.equal(normalizeMaxConcurrentCards('   '), 2);
    assert.equal(normalizeMaxConcurrentCards('abc'), 2);
    assert.equal(normalizeMaxConcurrentCards(Number.NaN), 2);
    assert.equal(normalizeMaxConcurrentCards(Number.POSITIVE_INFINITY), 2);
    assert.equal(normalizeMaxConcurrentCards(0), 1);
    assert.equal(normalizeMaxConcurrentCards(-5), 1);
    assert.equal(normalizeMaxConcurrentCards(3.9), 3);
    assert.equal(normalizeMaxConcurrentCards('4'), 4);

    assert.equal(
      store.updateConfig({ maxConcurrentCards: 0 }).maxConcurrentCards,
      1,
    );
    assert.equal(
      store.updateConfig({ maxConcurrentCards: Number.NaN }).maxConcurrentCards,
      2,
    );
    assert.equal(
      store.updateConfig({ maxConcurrentCards: 3.7 }).maxConcurrentCards,
      3,
    );
  });

  it('limits running agents to maxConcurrentCards (default 2) and drains waiting cards in FIFO order', async () => {
    const c1 = createTestCard('todo', 'fifo-1');
    const c2 = createTestCard('todo', 'fifo-2');
    const c3 = createTestCard('todo', 'fifo-3');
    const c4 = createTestCard('todo', 'fifo-4');

    const p1 = runAgentForCard(c1.id, { heartbeatIntervalMs: 0 });
    const p2 = runAgentForCard(c2.id, { heartbeatIntervalMs: 0 });
    await runAgentForCard(c3.id, { heartbeatIntervalMs: 0 });
    await runAgentForCard(c4.id, { heartbeatIntervalMs: 0 });

    // Re-running an already queued card preserves its FIFO position ahead of fifo-4.
    await runAgentForCard(c3.id, { heartbeatIntervalMs: 0 });

    assert.equal(isCardRunning(c1.id), true);
    assert.equal(isCardRunning(c2.id), true);
    assert.equal(isCardQueued(c3.id), true);
    assert.equal(isCardQueued(c4.id), true);
    assert.equal(store.getCard(c1.id)?.agentStatus, 'running');
    assert.equal(store.getCard(c2.id)?.agentStatus, 'running');
    assert.equal(store.getCard(c3.id)?.agentStatus, 'queued');
    assert.equal(store.getCard(c4.id)?.agentStatus, 'queued');

    await waitFor(
      () => readStartedOrder().length === 2,
      'first two cards started',
    );
    assert.deepEqual(
      new Set(readStartedOrder()),
      new Set(['fifo-1', 'fifo-2']),
    );

    releaseCard('fifo-1');
    await p1;
    await waitFor(
      () => store.getCard(c3.id)?.agentStatus === 'running',
      'fifo-3 running',
    );
    assert.equal(store.getCard(c4.id)?.agentStatus, 'queued');

    releaseCard('fifo-2');
    await p2;
    await waitFor(
      () => store.getCard(c4.id)?.agentStatus === 'running',
      'fifo-4 running',
    );

    releaseCard('fifo-3');
    releaseCard('fifo-4');
    await waitFor(
      () =>
        store.getCard(c3.id)?.column === 'pr_review' &&
        store.getCard(c4.id)?.column === 'pr_review',
      'fifo-3 and fifo-4 finished',
    );

    const order = readStartedOrder();
    assert.equal(order.length, 4);
    assert.equal(order[2], 'fifo-3');
    assert.equal(order[3], 'fifo-4');
  });

  it('queues auto-picked cards when maxConcurrentCards slots are full', async () => {
    store.updateConfig({ maxConcurrentCards: 1, autoPickDelaySec: 2 });
    const c1 = createTestCard('todo', 'auto-1');
    const c2 = createTestCard('todo', 'auto-2');

    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      scheduleCardIfEligible(c1.id);
      scheduleCardIfEligible(c2.id);
      mock.timers.tick(2000);
    } finally {
      mock.timers.reset();
    }

    assert.equal(store.getCard(c1.id)?.agentStatus, 'running');
    assert.equal(store.getCard(c2.id)?.agentStatus, 'queued');
    assert.equal(isCardQueued(c2.id), true);

    releaseCard('auto-1');
    await waitFor(
      () => store.getCard(c1.id)?.column === 'pr_review',
      'auto-1 finished',
    );
    await waitFor(
      () => store.getCard(c2.id)?.agentStatus === 'running',
      'auto-2 running',
    );

    releaseCard('auto-2');
    await waitFor(
      () => store.getCard(c2.id)?.column === 'pr_review',
      'auto-2 finished',
    );
  });

  it('drains queued cards when maxConcurrentCards increases and lets running cards finish when decreased', async () => {
    store.updateConfig({ maxConcurrentCards: 1 });
    const c1 = createTestCard('todo', 'dyn-1');
    const c2 = createTestCard('todo', 'dyn-2');
    const c3 = createTestCard('todo', 'dyn-3');

    const p1 = runAgentForCard(c1.id, { heartbeatIntervalMs: 0 });
    await runAgentForCard(c2.id, { heartbeatIntervalMs: 0 });
    await runAgentForCard(c3.id, { heartbeatIntervalMs: 0 });

    assert.equal(store.getCard(c1.id)?.agentStatus, 'running');
    assert.equal(store.getCard(c2.id)?.agentStatus, 'queued');
    assert.equal(store.getCard(c3.id)?.agentStatus, 'queued');

    // Increase to 3 -> both queued cards should start immediately.
    store.updateConfig({ maxConcurrentCards: 3 });
    drainQueue();
    assert.equal(store.getCard(c2.id)?.agentStatus, 'running');
    assert.equal(store.getCard(c3.id)?.agentStatus, 'running');

    // Lower back to 1 while 3 are running -> running cards continue; 4th queues until all 3 finish.
    store.updateConfig({ maxConcurrentCards: 1 });
    const c4 = createTestCard('todo', 'dyn-4');
    await runAgentForCard(c4.id, { heartbeatIntervalMs: 0 });
    assert.equal(store.getCard(c4.id)?.agentStatus, 'queued');

    releaseCard('dyn-1');
    await p1;
    await waitFor(
      () => store.getCard(c1.id)?.column === 'pr_review',
      'dyn-1 finished',
    );
    assert.equal(store.getCard(c4.id)?.agentStatus, 'queued');

    releaseCard('dyn-2');
    await waitFor(
      () => store.getCard(c2.id)?.column === 'pr_review',
      'dyn-2 finished',
    );
    assert.equal(store.getCard(c4.id)?.agentStatus, 'queued');

    releaseCard('dyn-3');
    await waitFor(
      () => store.getCard(c3.id)?.column === 'pr_review',
      'dyn-3 finished',
    );
    await waitFor(
      () => store.getCard(c4.id)?.agentStatus === 'running',
      'dyn-4 running',
    );

    releaseCard('dyn-4');
    await waitFor(
      () => store.getCard(c4.id)?.column === 'pr_review',
      'dyn-4 finished',
    );
  });

  it('removes queued cards when moved to an ineligible column, cancelled, stopped, or paused', async () => {
    store.updateConfig({ maxConcurrentCards: 1 });
    const c1 = createTestCard('todo', 'keep-1');
    const c2 = createTestCard('todo', 'skip-2');
    const c3 = createTestCard('todo', 'cancel-3');
    const c4 = createTestCard('todo', 'stop-4');
    const c5 = createTestCard('todo', 'run-5');

    const p1 = runAgentForCard(c1.id, { heartbeatIntervalMs: 0 });
    await runAgentForCard(c2.id, { heartbeatIntervalMs: 0 });
    await runAgentForCard(c3.id, { heartbeatIntervalMs: 0 });
    await runAgentForCard(c4.id, { heartbeatIntervalMs: 0 });
    await runAgentForCard(c5.id, { heartbeatIntervalMs: 0 });

    store.updateCard(c2.id, { column: 'done' });
    scheduleCardIfEligible(c2.id);
    assert.equal(store.getCard(c2.id)?.agentStatus, 'idle');
    assert.equal(isCardQueued(c2.id), false);

    cancelScheduledCard(c3.id);
    assert.equal(isCardQueued(c3.id), false);

    assert.equal(stopAgentForCard(c4.id), true);
    assert.equal(store.getCard(c4.id)?.agentStatus, 'idle');
    assert.equal(isCardQueued(c4.id), false);

    releaseCard('keep-1');
    await p1;
    await waitFor(
      () => store.getCard(c5.id)?.agentStatus === 'running',
      'run-5 running',
    );
    assert.equal(store.getCard(c2.id)?.column, 'done');
    assert.equal(store.getCard(c3.id)?.column, 'todo');
    assert.equal(store.getCard(c4.id)?.column, 'todo');

    // Queue another card and pause auto-pickup -> waiting queue should be cleared
    const c6 = createTestCard('todo', 'pause-6');
    await runAgentForCard(c6.id, { heartbeatIntervalMs: 0 });
    assert.equal(isCardQueued(c6.id), true);
    const cancelled = pauseAutoPickup();
    assert.ok(cancelled.includes(c6.id));
    assert.equal(isCardQueued(c6.id), false);
    assert.equal(store.getCard(c6.id)?.agentStatus, 'idle');

    releaseCard('run-5');
    await waitFor(
      () => store.getCard(c5.id)?.column === 'pr_review',
      'run-5 finished',
    );
    assert.equal(store.getCard(c6.id)?.column, 'todo');
    assert.equal(store.getCard(c6.id)?.agentStatus, 'idle');
  });

  it('preserves resolve_conflict mode when a queued conflict resolution drains', async () => {
    store.updateConfig({ maxConcurrentCards: 1 });
    const c1 = createTestCard('todo', 'slot-holder');
    const c2 = createTestCard('pr_review', 'queued-conflict');

    const p1 = runAgentForCard(c1.id, { heartbeatIntervalMs: 0 });
    await runAgentForCard(c2.id, {
      mode: 'resolve_conflict',
      heartbeatIntervalMs: 0,
    });

    assert.equal(store.getCard(c2.id)?.agentStatus, 'queued');
    assert.equal(isCardQueued(c2.id), true);

    releaseCard('slot-holder');
    await p1;
    await waitFor(
      () => store.getCard(c2.id)?.agentStatus === 'running',
      'conflict card running',
    );
    assert.equal(store.getCard(c2.id)?.agentProgress?.mode, 'resolve_conflict');

    releaseCard('queued-conflict');
    await waitFor(
      () =>
        store.getCard(c2.id)?.column === 'pr_review' &&
        store.getCard(c2.id)?.agentStatus === 'idle',
      'conflict card finished',
    );
    assert.match(
      store.getCard(c2.id)?.comments.at(-1)?.text ?? '',
      /Merge conflicts resolved \(exit 0\)/,
    );
  });

  it('releases the concurrency slot when a command fails to spawn', async () => {
    store.updateConfig({
      maxConcurrentCards: 1,
      agentCommand: 'nonexistent-ideas-board-binary-xyz',
    });
    const c1 = createTestCard('todo', 'err-1');
    const c2 = createTestCard('todo', 'err-2');

    await Promise.all([
      runAgentForCard(c1.id, { heartbeatIntervalMs: 0 }),
      runAgentForCard(c2.id, { heartbeatIntervalMs: 0 }),
    ]);
    await waitFor(
      () =>
        store.getCard(c1.id)?.agentStatus === 'error' &&
        store.getCard(c2.id)?.agentStatus === 'error',
      'both spawn errors settled',
    );
  });
});
