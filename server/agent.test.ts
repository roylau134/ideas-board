import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, it, mock } from 'node:test';
import { DEFAULT_NEW_CARD_COLUMN } from '../src/types.js';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-board-agent-test-'));
const dataFile = path.join(tempDir, 'state.json');
process.env.IDEAS_BOARD_DATA_FILE = dataFile;

const { store } = await import('./store.js');
const { cancelScheduledCard, scheduleCardIfEligible } = await import('./agent.js');

const createdCardIds: string[] = [];

function createTestCard(column?: 'triage' | 'todo' | 'done') {
  const card = store.createCard({ title: 'Test card', description: 'desc', column });
  createdCardIds.push(card.id);
  return card;
}

describe('triage auto-move to TODO and agent pickup', () => {
  beforeEach(() => {
    for (const id of createdCardIds.splice(0)) {
      cancelScheduledCard(id);
      store.deleteCard(id);
    }
    store.updateConfig({
      repoPath: tempDir,
      repoPrompt: '',
      agentCommand: 'node -e process.exit(0)',
      autoPickDelaySec: 5,
    });
  });

  after(() => {
    for (const id of createdCardIds.splice(0)) {
      cancelScheduledCard(id);
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('defaults new cards to triage', () => {
    assert.equal(DEFAULT_NEW_CARD_COLUMN, 'triage');
    const card = createTestCard();
    assert.equal(card.column, 'triage');
  });

  it('keeps card in triage for 5s, then moves to todo and runs the agent', async () => {
    const transitions: string[] = [];
    const card = createTestCard('triage');
    const unsubscribe = store.subscribe((state) => {
      const updated = state.cards.find((c) => c.id === card.id);
      if (updated && transitions.at(-1) !== updated.column) {
        transitions.push(updated.column);
      }
    });

    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      scheduleCardIfEligible(card.id, { promoteFromTriage: true });
      assert.equal(store.getCard(card.id)?.column, 'triage');
      assert.equal(store.getCard(card.id)?.agentStatus, 'queued');

      mock.timers.tick(4999);
      assert.equal(store.getCard(card.id)?.column, 'triage');
      assert.equal(store.getCard(card.id)?.agentStatus, 'queued');

      mock.timers.tick(1);
    } finally {
      mock.timers.reset();
    }

    // Wait for the spawned `node -e process.exit(0)` process to finish.
    await new Promise<void>((resolve, reject) => {
      const deadline = Date.now() + 5000;
      const check = () => {
        const current = store.getCard(card.id);
        if (current?.column === 'pr_review') {
          resolve();
        } else if (current?.agentStatus === 'error') {
          reject(new Error(`Agent entered error state: ${JSON.stringify(current.comments)}`));
        } else if (Date.now() > deadline) {
          reject(new Error(`Timed out waiting for agent completion; got ${JSON.stringify(current)}`));
        } else {
          setTimeout(check, 20);
        }
      };
      check();
    });

    unsubscribe();

    assert.deepEqual(transitions, ['triage', 'todo', 'in_progress', 'pr_review']);
    assert.equal(store.getCard(card.id)?.agentStatus, 'idle');
  });

  it('moves triage card to todo even when repoPath becomes invalid, then records pickup error', () => {
    const missingRepo = path.join(tempDir, 'does-not-exist');
    store.updateConfig({ repoPath: missingRepo, autoPickDelaySec: 5 });

    const card = createTestCard('triage');
    const transitions: string[] = [];
    const unsubscribe = store.subscribe((state) => {
      const updated = state.cards.find((c) => c.id === card.id);
      if (updated && transitions.at(-1) !== updated.column) {
        transitions.push(updated.column);
      }
    });

    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      scheduleCardIfEligible(card.id, { promoteFromTriage: true });
      assert.equal(store.getCard(card.id)?.column, 'triage');
      mock.timers.tick(5000);
    } finally {
      mock.timers.reset();
      unsubscribe();
    }

    const latest = store.getCard(card.id);
    assert.deepEqual(transitions, ['triage', 'todo']);
    assert.equal(latest?.column, 'todo');
    assert.equal(latest?.agentStatus, 'error');
    assert.match(latest?.comments.at(-1)?.text ?? '', /invalid or missing local repo path/);
  });

  it('does not auto-promote cards moved into triage without promoteFromTriage', () => {
    const card = createTestCard('todo');

    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      scheduleCardIfEligible(card.id);
      assert.equal(store.getCard(card.id)?.agentStatus, 'queued');

      store.updateCard(card.id, { column: 'triage' });
      scheduleCardIfEligible(card.id);
      assert.equal(store.getCard(card.id)?.agentStatus, 'idle');

      mock.timers.tick(10000);
      assert.equal(store.getCard(card.id)?.column, 'triage');
      assert.equal(store.getCard(card.id)?.agentStatus, 'idle');
    } finally {
      mock.timers.reset();
    }
  });

  it('cancels pending triage promotion when moved to another column before delay elapses', () => {
    const card = createTestCard('triage');

    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      scheduleCardIfEligible(card.id, { promoteFromTriage: true });
      assert.equal(store.getCard(card.id)?.agentStatus, 'queued');

      store.updateCard(card.id, { column: 'done' });
      scheduleCardIfEligible(card.id);
      assert.equal(store.getCard(card.id)?.agentStatus, 'idle');

      mock.timers.tick(10000);
      assert.equal(store.getCard(card.id)?.column, 'done');
      assert.equal(store.getCard(card.id)?.agentStatus, 'idle');
    } finally {
      mock.timers.reset();
    }
  });

  it('does not schedule triage cards when repoPath is empty', () => {
    store.updateConfig({ repoPath: '   ' });
    const card = createTestCard('triage');

    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      scheduleCardIfEligible(card.id, { promoteFromTriage: true });
      assert.equal(store.getCard(card.id)?.agentStatus, 'idle');
      mock.timers.tick(10000);
      assert.equal(store.getCard(card.id)?.column, 'triage');
    } finally {
      mock.timers.reset();
    }
  });

  it('cancels pending triage promotion on explicit cancelScheduledCard', () => {
    const card = createTestCard('triage');

    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      scheduleCardIfEligible(card.id, { promoteFromTriage: true });
      cancelScheduledCard(card.id);
      mock.timers.tick(10000);
      assert.equal(store.getCard(card.id)?.column, 'triage');
    } finally {
      mock.timers.reset();
    }
  });
});
