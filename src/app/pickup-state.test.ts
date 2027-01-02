import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { computePickupDisplayState, countPickupCards } from './pickup-state.js';

describe('LLM auto-pickup display state helpers', () => {
  it('counts waiting TODO, Request AI Update, queued, and running cards accurately', () => {
    const counts = countPickupCards([
      { column: 'triage', agentStatus: 'idle' },
      { column: 'todo', agentStatus: 'idle' },
      { column: 'todo', agentStatus: 'idle' },
      { column: 'todo', agentStatus: 'error' },
      { column: 'todo', agentStatus: 'queued' },
      { column: 'request_ai_update', agentStatus: 'idle' },
      { column: 'in_progress', agentStatus: 'running' },
      { column: 'pr_review', agentStatus: 'idle' },
      { column: 'done', agentStatus: 'idle' },
    ]);

    assert.deepEqual(counts, {
      todoIdleCount: 2,
      updateIdleCount: 1,
      totalWaitingCount: 3,
      queuedCount: 1,
      runningCount: 1,
    });
  });

  it('returns active labels and no banner when auto-pickup is enabled', () => {
    const state = computePickupDisplayState({
      autoPickupPaused: false,
      cards: [{ column: 'todo', agentStatus: 'queued' }],
    });

    assert.equal(state.paused, false);
    assert.equal(state.headerButtonLabel, 'Stop Pickup');
    assert.equal(state.todoColumnLabel, 'Pause');
    assert.equal(state.bannerText, null);
    assert.match(state.headerButtonTitle, /running agents will continue/i);
  });

  it('returns paused banner with waiting and running counts when auto-pickup is paused', () => {
    const pausedWithWork = computePickupDisplayState({
      autoPickupPaused: true,
      cards: [
        { column: 'todo', agentStatus: 'idle' },
        { column: 'todo', agentStatus: 'idle' },
        { column: 'in_progress', agentStatus: 'running' },
      ],
    });

    assert.equal(pausedWithWork.paused, true);
    assert.equal(pausedWithWork.headerButtonLabel, 'Resume Pickup');
    assert.equal(pausedWithWork.todoColumnLabel, 'Paused · Resume');
    assert.match(pausedWithWork.headerButtonTitle, /2 waiting cards/);
    assert.match(pausedWithWork.bannerText ?? '', /2 cards waiting in queue/);
    assert.match(
      pausedWithWork.bannerText ?? '',
      /1 running agent will finish normally/,
    );

    const pausedEmpty = computePickupDisplayState({
      autoPickupPaused: true,
      cards: [{ column: 'triage', agentStatus: 'idle' }],
    });

    assert.equal(pausedEmpty.paused, true);
    assert.match(pausedEmpty.bannerText ?? '', /no cards waiting yet/);
    assert.match(
      pausedEmpty.bannerText ?? '',
      /manual Run Agent Now and Resolve Conflict still work/,
    );
  });
});
