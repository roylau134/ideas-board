import assert from 'node:assert/strict';
import { describe, it, mock } from 'node:test';
import {
  connectBoardSocket,
  mergeInitialBoardState,
  upsertCard,
  type WebSocketLike,
} from '../src/boardState.js';
import type { BoardState, Card } from '../src/types.js';

function makeCard(overrides: Partial<Card> = {}): Card {
  return {
    id: overrides.id ?? 'card_1',
    title: overrides.title ?? 'Test card',
    description: overrides.description ?? '',
    column: overrides.column ?? 'triage',
    agentStatus: overrides.agentStatus ?? 'idle',
    comments: overrides.comments ?? [],
    createdAt: overrides.createdAt ?? '2026-01-01T00:00:00.000Z',
    updatedAt: overrides.updatedAt ?? '2026-01-01T00:00:00.000Z',
  };
}

function makeState(cards: Card[] = []): BoardState {
  return {
    config: {
      repoPath: '/tmp/repo',
      repoPrompt: '',
      agentCommand: 'agy',
      autoPickDelaySec: 5,
    },
    cards,
  };
}

describe('upsertCard', () => {
  it('prepends a newly created card so it appears immediately without a refresh', () => {
    const existing = makeCard({ id: 'card_old', title: 'Old' });
    const created = makeCard({ id: 'card_new', title: 'New' });

    const next = upsertCard(makeState([existing]), created);

    assert.deepEqual(
      next.cards.map((c) => c.id),
      ['card_new', 'card_old'],
    );
  });

  it('deduplicates when the same card already arrived over WebSocket', () => {
    const card = makeCard({
      id: 'card_1',
      title: 'Created',
      agentStatus: 'queued',
      updatedAt: '2026-01-01T00:00:01.000Z',
    });

    const next = upsertCard(makeState([card]), card);

    assert.equal(next.cards.length, 1);
    assert.deepEqual(next.cards[0], card);
  });

  it('does not overwrite a newer WebSocket card state with an older POST response', () => {
    const newer = makeCard({
      id: 'card_1',
      column: 'todo',
      agentStatus: 'running',
      updatedAt: '2026-01-01T00:00:10.000Z',
    });
    const older = makeCard({
      id: 'card_1',
      column: 'triage',
      agentStatus: 'idle',
      updatedAt: '2026-01-01T00:00:01.000Z',
    });

    const state = makeState([newer]);
    const next = upsertCard(state, older);

    assert.equal(next, state);
    assert.equal(next.cards[0].column, 'todo');
    assert.equal(next.cards[0].agentStatus, 'running');
  });

  it('updates an existing card in place when the incoming card is newer', () => {
    const older = makeCard({
      id: 'card_1',
      title: 'v1',
      updatedAt: '2026-01-01T00:00:01.000Z',
    });
    const other = makeCard({ id: 'card_2', title: 'other' });
    const newer = makeCard({
      id: 'card_1',
      title: 'v2',
      updatedAt: '2026-01-01T00:00:05.000Z',
    });

    const next = upsertCard(makeState([other, older]), newer);

    assert.deepEqual(
      next.cards.map((c) => c.id),
      ['card_2', 'card_1'],
    );
    assert.equal(next.cards[1].title, 'v2');
  });
});

describe('mergeInitialBoardState', () => {
  it('returns the incoming snapshot when local state has no cards', () => {
    const incoming = makeState([makeCard({ id: 'card_1' })]);
    const merged = mergeInitialBoardState(makeState([]), incoming);

    assert.equal(merged, incoming);
  });

  it('preserves a card created locally before the initial /api/state response resolves', () => {
    const existingOnServer = makeCard({ id: 'card_existing' });
    const newlyCreated = makeCard({
      id: 'card_created',
      updatedAt: '2026-01-01T00:00:02.000Z',
    });

    const merged = mergeInitialBoardState(
      makeState([newlyCreated]),
      makeState([existingOnServer]),
    );

    assert.deepEqual(
      merged.cards.map((c) => c.id),
      ['card_created', 'card_existing'],
    );
  });

  it('deduplicates cards present in both states while keeping the newer version', () => {
    const localNewer = makeCard({
      id: 'card_1',
      agentStatus: 'queued',
      updatedAt: '2026-01-01T00:00:05.000Z',
    });
    const staleFetched = makeCard({
      id: 'card_1',
      agentStatus: 'idle',
      updatedAt: '2026-01-01T00:00:01.000Z',
    });

    const merged = mergeInitialBoardState(makeState([localNewer]), makeState([staleFetched]));

    assert.equal(merged.cards.length, 1);
    assert.equal(merged.cards[0].agentStatus, 'queued');
  });
});

describe('connectBoardSocket', () => {
  it('delivers state updates, reconnects after close, and stops cleanly on dispose', () => {
    const sockets: Array<WebSocketLike & { closed: boolean }> = [];
    const statuses: boolean[] = [];
    const states: BoardState[] = [];

    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      const dispose = connectBoardSocket({
        url: 'ws://127.0.0.1:4173/ws',
        reconnectDelayMs: 1000,
        onStatusChange: (connected) => statuses.push(connected),
        onState: (state) => states.push(state),
        createSocket: () => {
          const fake = {
            onopen: null,
            onclose: null,
            onmessage: null,
            closed: false,
            close() {
              this.closed = true;
            },
          };
          sockets.push(fake);
          return fake;
        },
      });

      assert.equal(sockets.length, 1);
      sockets[0].onopen?.({});
      assert.deepEqual(statuses, [true]);

      const snapshot1 = makeState([makeCard({ id: 'card_1' })]);
      sockets[0].onmessage?.({ data: JSON.stringify({ type: 'state', data: snapshot1 }) });
      sockets[0].onmessage?.({ data: JSON.stringify({ type: 'ping' }) });
      sockets[0].onmessage?.({ data: '{invalid-json' });
      assert.deepEqual(states, [snapshot1]);

      // Simulate unexpected disconnect.
      sockets[0].onclose?.({});
      assert.deepEqual(statuses, [true, false]);

      // Should not reconnect before delay elapses.
      mock.timers.tick(999);
      assert.equal(sockets.length, 1);

      // Reconnects after delay and delivers fresh state.
      mock.timers.tick(1);
      assert.equal(sockets.length, 2);
      sockets[1].onopen?.({});
      assert.deepEqual(statuses, [true, false, true]);

      const snapshot2 = makeState([makeCard({ id: 'card_2' }), makeCard({ id: 'card_1' })]);
      sockets[1].onmessage?.({ data: JSON.stringify({ type: 'state', data: snapshot2 }) });
      assert.deepEqual(states, [snapshot1, snapshot2]);

      // Disposing closes the active socket and prevents further reconnects.
      dispose();
      assert.equal(sockets[1].closed, true);
      sockets[1].onclose?.({});
      mock.timers.tick(5000);
      assert.equal(sockets.length, 2);
      assert.deepEqual(statuses, [true, false, true]);
    } finally {
      mock.timers.reset();
    }
  });
});
