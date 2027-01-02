import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, it, mock } from 'node:test';

import {
  DEFAULT_NEW_CARD_COLUMN,
  type ColumnId,
} from '../../../shared/types.js';

const tempDir = fs.mkdtempSync(
  path.join(os.tmpdir(), 'ideas-board-agent-sched-test-'),
);
process.env.IDEAS_BOARD_DATA_FILE = path.join(tempDir, 'state.json');

const { store } = await import('../../store.js');
const {
  cancelScheduledCard,
  isAgentRunning,
  isAutoPickupPaused,
  pauseAutoPickup,
  resumeAutoPickup,
  runAgentForCard,
  scheduleCardIfEligible,
  setAutoPickupPaused,
  stopAgentForCard,
} = await import('../agent.js');

const createdCardIds: string[] = [];

const createTestCard = (column?: ColumnId) => {
  const card = store.createCard({
    title: 'Test card',
    description: 'desc',
    column,
  });
  createdCardIds.push(card.id);
  return store.getCard(card.id)!;
};

const waitFor = async (
  predicate: () => boolean,
  timeoutMs = 5000,
  label = 'condition',
): Promise<void> => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`Timed out waiting for ${label}`);
};

describe('triage auto-move to TODO and agent pickup', () => {
  beforeEach(() => {
    createdCardIds.splice(0).forEach((id) => {
      cancelScheduledCard(id);
      store.deleteCard(id);
    });
    store.updateConfig({
      repoPath: tempDir,
      repoPrompt: '',
      agentCommand: 'node -e process.exit(0)',
      autoPickDelaySec: 5,
      autoPickupPaused: false,
      requirePlanApproval: false,
    });
  });

  after(() => {
    createdCardIds.splice(0).forEach((id) => {
      cancelScheduledCard(id);
    });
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

    await new Promise<void>((resolve, reject) => {
      const deadline = Date.now() + 5000;
      const check = () => {
        const current = store.getCard(card.id);
        if (current?.column === 'pr_review') {
          resolve();
        } else if (current?.agentStatus === 'error') {
          reject(
            new Error(
              `Agent entered error state: ${JSON.stringify(current.comments)}`,
            ),
          );
        } else if (Date.now() > deadline) {
          reject(
            new Error(
              `Timed out waiting for agent completion; got ${JSON.stringify(current)}`,
            ),
          );
        } else {
          setTimeout(check, 20);
        }
      };
      check();
    });

    unsubscribe();

    assert.deepEqual(transitions, [
      'triage',
      'todo',
      'in_progress',
      'pr_review',
    ]);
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
    assert.match(
      latest?.comments.at(-1)?.text ?? '',
      /invalid or missing local repo path/,
    );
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

describe('auto-pickup pause and resume', () => {
  beforeEach(() => {
    createdCardIds.splice(0).forEach((id) => {
      stopAgentForCard(id);
      store.deleteCard(id);
    });
    store.updateConfig({
      repoPath: tempDir,
      repoPrompt: '',
      agentCommand: 'node -e process.exit(0)',
      autoPickDelaySec: 5,
      autoPickupPaused: false,
      requirePlanApproval: false,
    });
  });

  after(() => {
    createdCardIds.splice(0).forEach((id) => {
      stopAgentForCard(id);
    });
    setAutoPickupPaused(false);
  });

  it('prevents scheduling triage, todo, and request_ai_update cards while paused', () => {
    const result = setAutoPickupPaused(true);
    assert.equal(result.autoPickupPaused, true);
    assert.equal(isAutoPickupPaused(), true);

    const triageCard = createTestCard('triage');
    const todoCard = createTestCard('todo');
    const updateCard = createTestCard('request_ai_update');

    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      scheduleCardIfEligible(triageCard.id, { promoteFromTriage: true });
      scheduleCardIfEligible(todoCard.id);
      scheduleCardIfEligible(updateCard.id);

      assert.equal(store.getCard(triageCard.id)?.agentStatus, 'idle');
      assert.equal(store.getCard(todoCard.id)?.agentStatus, 'idle');
      assert.equal(store.getCard(updateCard.id)?.agentStatus, 'idle');

      mock.timers.tick(15000);
      assert.equal(store.getCard(triageCard.id)?.column, 'triage');
      assert.equal(store.getCard(todoCard.id)?.column, 'todo');
      assert.equal(store.getCard(updateCard.id)?.column, 'request_ai_update');
    } finally {
      mock.timers.reset();
    }
  });

  it('cancels queued cards on pause without interrupting already-running agents', async () => {
    const slowScript = path.join(tempDir, 'slow-pause-test.mjs');
    fs.writeFileSync(
      slowScript,
      'setTimeout(() => process.exit(0), 200);\n',
      'utf8',
    );
    store.updateConfig({
      agentCommand: `node ${slowScript}`,
      autoPickDelaySec: 10,
    });

    const runningCard = createTestCard('todo');
    const queuedTodoCard = createTestCard('todo');
    const queuedTriageCard = createTestCard('triage');

    const runPromise = runAgentForCard(runningCard.id);
    await waitFor(
      () => isAgentRunning(runningCard.id),
      3000,
      'running agent to start',
    );

    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      scheduleCardIfEligible(queuedTodoCard.id);
      scheduleCardIfEligible(queuedTriageCard.id, { promoteFromTriage: true });
      assert.equal(store.getCard(queuedTodoCard.id)?.agentStatus, 'queued');
      assert.equal(store.getCard(queuedTriageCard.id)?.agentStatus, 'queued');

      const pauseResult = setAutoPickupPaused(true);
      assert.equal(pauseResult.autoPickupPaused, true);
      assert.ok(pauseResult.cancelledCardIds.includes(queuedTodoCard.id));
      assert.ok(pauseResult.cancelledCardIds.includes(queuedTriageCard.id));
      assert.equal(store.getCard(queuedTodoCard.id)?.agentStatus, 'idle');
      assert.equal(store.getCard(queuedTriageCard.id)?.agentStatus, 'idle');

      assert.equal(isAgentRunning(runningCard.id), true);
      assert.equal(store.getCard(runningCard.id)?.agentStatus, 'running');

      mock.timers.tick(15000);
      assert.equal(store.getCard(queuedTodoCard.id)?.column, 'todo');
      assert.equal(store.getCard(queuedTriageCard.id)?.column, 'triage');
    } finally {
      mock.timers.reset();
    }

    await runPromise;
    assert.equal(store.getCard(runningCard.id)?.column, 'pr_review');
    assert.equal(store.getCard(runningCard.id)?.agentStatus, 'idle');
  });

  it('still allows manual runAgentForCard while auto-pickup is paused', async () => {
    setAutoPickupPaused(true);
    const card = createTestCard('todo');

    await runAgentForCard(card.id);

    const updated = store.getCard(card.id);
    assert.equal(updated?.column, 'pr_review');
    assert.equal(updated?.agentStatus, 'idle');
  });

  it('schedules waiting idle todo and request_ai_update cards on resume, leaving triage and error cards untouched', () => {
    setAutoPickupPaused(true);

    const todoIdle = createTestCard('todo');
    const updateIdle = createTestCard('request_ai_update');
    const todoError = createTestCard('todo');
    store.updateCard(todoError.id, { agentStatus: 'error' });
    const triageIdle = createTestCard('triage');
    const doneIdle = createTestCard('done');
    const cancelledIdle = createTestCard('cancelled');

    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      const resumeResult = setAutoPickupPaused(false);
      assert.equal(resumeResult.autoPickupPaused, false);
      assert.deepEqual(
        new Set(resumeResult.scheduledCardIds),
        new Set([todoIdle.id, updateIdle.id]),
      );

      assert.equal(store.getCard(todoIdle.id)?.agentStatus, 'queued');
      assert.equal(store.getCard(updateIdle.id)?.agentStatus, 'queued');
      assert.equal(store.getCard(todoError.id)?.agentStatus, 'error');
      assert.equal(store.getCard(triageIdle.id)?.agentStatus, 'idle');
      assert.equal(store.getCard(doneIdle.id)?.agentStatus, 'idle');
      assert.equal(store.getCard(cancelledIdle.id)?.agentStatus, 'idle');

      cancelScheduledCard(todoIdle.id);
      store.updateCard(todoIdle.id, { agentStatus: 'idle' });
      const repeatResume = setAutoPickupPaused(false);
      assert.deepEqual(repeatResume.scheduledCardIds, []);
      assert.equal(store.getCard(todoIdle.id)?.agentStatus, 'idle');

      pauseAutoPickup();
      assert.equal(resumeAutoPickup().length, 2);
      pauseAutoPickup();
    } finally {
      mock.timers.reset();
    }
  });
});

after(() => {
  createdCardIds.splice(0).forEach((id) => {
    stopAgentForCard(id);
  });
  fs.rmSync(tempDir, { recursive: true, force: true });
});
