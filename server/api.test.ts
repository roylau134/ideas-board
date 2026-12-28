/**
 * System Diagram (HTTP API, WebSocket & Restart Persistence Integration)
 *
 *   [HTTP Client / WebSocket Client]
 *         |                ^
 *         | REST API       | /ws state broadcasts
 *         v                |
 *   server/index.ts (ephemeral PORT + isolated IDEAS_BOARD_DATA_FILE)
 *     - GET  /api/state
 *     - PUT  /api/config
 *     - POST /api/cards
 *     - PATCH /api/cards/:id (normalizes/validates prUrl, preserves across moves, clears on null)
 *     - POST /api/cards/:id/comments (captures explicit PR_URL:)
 *     - POST /api/cards/:id/run | /stop | /resolve-conflict
 *     - POST /api/sync
 *         |
 *         v
 *   Store (.ideas-board.json) --[server restart]--> reloads & hydrates prUrl
 */
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import WebSocket from 'ws';
import type { BoardState, SyncStatus } from '../src/types.js';

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (addr && typeof addr !== 'string') {
        const { port } = addr;
        srv.close(() => resolve(port));
      } else {
        srv.close(() => reject(new Error('Failed to obtain free port')));
      }
    });
    srv.on('error', reject);
  });
}

async function waitForServer(baseUrl: string): Promise<void> {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/state`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('Server failed to start in time');
}

describe('POST /api/cards triage -> TODO -> agent integration', () => {
  let tempDir: string;
  let port: number;
  let baseUrl: string;
  let child: ChildProcess;

  before(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-board-api-test-'));
    port = await getFreePort();
    baseUrl = `http://127.0.0.1:${port}`;
    const tsxBin = path.join(process.cwd(), 'node_modules', '.bin', 'tsx');
    child = spawn(tsxBin, ['server/index.ts'], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        PORT: String(port),
        IDEAS_BOARD_DATA_FILE: path.join(tempDir, 'state.json'),
        IDEAS_BOARD_SYNC_INTERVAL_MS: '0',
      },
      stdio: 'pipe',
    });
    await waitForServer(baseUrl);
  });

  after(() => {
    child?.kill('SIGTERM');
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('creates cards under triage and transitions triage -> todo -> in_progress -> pr_review', async () => {
    await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoPath: tempDir,
        agentCommand: 'node -e process.exit(0)',
        autoPickDelaySec: 1,
      }),
    });

    const events: BoardState[] = [];
    let createdId = '';
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);

    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });

    const done = new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error('Timed out waiting for pr_review'));
      }, 6000);

      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString()) as { type: string; data: BoardState };
        if (msg.type !== 'state') return;
        events.push(msg.data);
        if (createdId) {
          const card = msg.data.cards.find((c) => c.id === createdId);
          if (card?.column === 'pr_review') {
            clearTimeout(timeout);
            resolve();
          }
        }
      });
    });

    const res = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'API test task', description: 'Verify triage flow' }),
    });
    assert.equal(res.status, 201);
    const card = (await res.json()) as { id: string; column: string; agentStatus: string };
    createdId = card.id;
    assert.equal(card.column, 'triage');
    assert.equal(card.agentStatus, 'queued');

    // In case pr_review arrived before createdId was assigned.
    if (!events.some((s) => s.cards.some((c) => c.id === createdId && c.column === 'pr_review'))) {
      await done;
    }
    ws.close();

    const transitions: string[] = [];
    for (const snapshot of events) {
      const c = snapshot.cards.find((item) => item.id === createdId);
      if (c && transitions.at(-1) !== c.column) {
        transitions.push(c.column);
      }
    }
    assert.deepEqual(transitions, ['triage', 'todo', 'in_progress', 'pr_review']);
  });

  it('cancels pending triage promotion when a card is deleted', async () => {
    await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoPath: tempDir,
        agentCommand: 'node -e process.exit(0)',
        autoPickDelaySec: 1,
      }),
    });

    const createRes = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Delete me quickly' }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as { id: string; column: string };
    assert.equal(created.column, 'triage');

    const delRes = await fetch(`${baseUrl}/api/cards/${created.id}`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);

    await new Promise((r) => setTimeout(r, 1200));
    const stateRes = await fetch(`${baseUrl}/api/state`);
    const state = (await stateRes.json()) as BoardState;
    assert.equal(state.cards.find((c) => c.id === created.id), undefined);
  });

  it('stops a running agent via POST /api/cards/:id/stop and handles errors', async () => {
    const notFoundRes = await fetch(`${baseUrl}/api/cards/missing-id/stop`, { method: 'POST' });
    assert.equal(notFoundRes.status, 404);

    await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoPath: tempDir,
        agentCommand: 'node -e setInterval(()=>{},1000)',
        autoPickDelaySec: 60,
      }),
    });

    const createRes = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Long running card', column: 'todo' }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as { id: string };

    // Cancel queued timer via stop endpoint
    const cancelRes = await fetch(`${baseUrl}/api/cards/${created.id}/stop`, { method: 'POST' });
    assert.equal(cancelRes.status, 200);
    assert.deepEqual(await cancelRes.json(), { ok: true, stopped: true });

    // Stopping an idle card reports stopped: false
    const idleRes = await fetch(`${baseUrl}/api/cards/${created.id}/stop`, { method: 'POST' });
    assert.equal(idleRes.status, 200);
    assert.deepEqual(await idleRes.json(), { ok: true, stopped: false });

    // Start the long-running agent and kill it
    const runRes = await fetch(`${baseUrl}/api/cards/${created.id}/run`, { method: 'POST' });
    assert.equal(runRes.status, 202);

    const startedDeadline = Date.now() + 4000;
    while (Date.now() < startedDeadline) {
      const s = (await (await fetch(`${baseUrl}/api/state`)).json()) as BoardState;
      if (s.cards.find((c) => c.id === created.id)?.agentStatus === 'running') break;
      await new Promise((r) => setTimeout(r, 25));
    }

    const killRes = await fetch(`${baseUrl}/api/cards/${created.id}/stop`, { method: 'POST' });
    assert.equal(killRes.status, 200);
    assert.deepEqual(await killRes.json(), { ok: true, stopped: true });

    const stoppedDeadline = Date.now() + 4000;
    let finalCard: BoardState['cards'][number] | undefined;
    while (Date.now() < stoppedDeadline) {
      const s = (await (await fetch(`${baseUrl}/api/state`)).json()) as BoardState;
      finalCard = s.cards.find((c) => c.id === created.id);
      if (finalCard?.agentStatus === 'idle') break;
      await new Promise((r) => setTimeout(r, 25));
    }

    assert.equal(finalCard?.agentStatus, 'idle');
    assert.equal(finalCard?.column, 'in_progress');
    assert.match(finalCard?.comments.at(-1)?.text ?? '', /Agent stopped by user/);
  });

  it('stops a running agent when moving a card to done', async () => {
    await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoPath: tempDir,
        agentCommand: 'node -e setInterval(()=>{},1000)',
        autoPickDelaySec: 60,
      }),
    });

    const createRes = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Move to done while running', column: 'todo' }),
    });
    const created = (await createRes.json()) as { id: string };

    await fetch(`${baseUrl}/api/cards/${created.id}/run`, { method: 'POST' });
    const startedDeadline = Date.now() + 4000;
    while (Date.now() < startedDeadline) {
      const s = (await (await fetch(`${baseUrl}/api/state`)).json()) as BoardState;
      if (s.cards.find((c) => c.id === created.id)?.agentStatus === 'running') break;
      await new Promise((r) => setTimeout(r, 25));
    }

    const patchRes = await fetch(`${baseUrl}/api/cards/${created.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ column: 'done' }),
    });
    assert.equal(patchRes.status, 200);

    const stoppedDeadline = Date.now() + 4000;
    let finalCard: BoardState['cards'][number] | undefined;
    while (Date.now() < stoppedDeadline) {
      const s = (await (await fetch(`${baseUrl}/api/state`)).json()) as BoardState;
      finalCard = s.cards.find((c) => c.id === created.id);
      if (finalCard?.agentStatus === 'idle') break;
      await new Promise((r) => setTimeout(r, 25));
    }

    assert.equal(finalCard?.column, 'done');
    assert.equal(finalCard?.agentStatus, 'idle');
    assert.match(finalCard?.comments.at(-1)?.text ?? '', /moved to Done/);
  });

  it('responds to POST /api/sync with sync summary, syncStatus, and WebSocket sync events', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });

    const syncEvents: SyncStatus[] = [];
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString()) as { type: string; data: SyncStatus };
      if (msg.type === 'sync') {
        syncEvents.push(msg.data);
      }
    });

    const res = await fetch(`${baseUrl}/api/sync`, { method: 'POST' });
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      ok: boolean;
      checkedRepos: number;
      trackedPrCards: number;
      untrackedPrReviewCards: number;
      mergedCardIds: string[];
      updatedPrUrlCardIds: string[];
      errors: unknown[];
      syncStatus: SyncStatus;
      state: BoardState;
    };
    assert.equal(body.ok, true);
    assert.equal(body.checkedRepos, 0);
    assert.deepEqual(body.mergedCardIds, []);
    assert.deepEqual(body.updatedPrUrlCardIds, []);
    assert.deepEqual(body.errors, []);
    assert.equal(body.syncStatus.status, 'ok');
    assert.equal(body.syncStatus.inFlight, false);
    assert.ok(body.syncStatus.lastCompletedAt);
    assert.ok(Array.isArray(body.state.cards));
    assert.equal(body.state.syncStatus?.status, 'ok');

    const deadline = Date.now() + 2000;
    while (syncEvents.length < 2 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 20));
    }
    ws.close();

    assert.deepEqual(
      syncEvents.map((e) => ({ status: e.status, inFlight: e.inFlight })),
      [
        { status: 'syncing', inFlight: true },
        { status: 'ok', inFlight: false },
      ],
    );
  });

  it('exposes sync status via GET /api/sync/status and updates untracked PR Review counts when prUrl is patched', async () => {
    const createRes = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Stuck PR Review card', column: 'pr_review' }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as { id: string };

    const beforeStatus = (await (await fetch(`${baseUrl}/api/sync/status`)).json()) as SyncStatus;
    assert.ok(beforeStatus.untrackedPrReviewCards >= 1);

    const patchRes = await fetch(`${baseUrl}/api/cards/${created.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prUrl: 'https://github.com/acme/ideas/pull/77/files' }),
    });
    assert.equal(patchRes.status, 200);
    const patched = (await patchRes.json()) as { prUrl?: string };
    assert.equal(patched.prUrl, 'https://github.com/acme/ideas/pull/77');

    const afterStatus = (await (await fetch(`${baseUrl}/api/sync/status`)).json()) as SyncStatus;
    assert.equal(afterStatus.untrackedPrReviewCards, beforeStatus.untrackedPrReviewCards - 1);
    assert.ok(afterStatus.trackedPrCards >= 1);

    const stateRes = await fetch(`${baseUrl}/api/state`);
    const state = (await stateRes.json()) as BoardState;
    assert.equal(state.syncStatus?.trackedPrCards, afterStatus.trackedPrCards);
    assert.equal(state.syncStatus?.untrackedPrReviewCards, afterStatus.untrackedPrReviewCards);

    await fetch(`${baseUrl}/api/cards/${created.id}`, { method: 'DELETE' });
  });

  it('returns 404 when resolving conflict for an unknown card', async () => {
    const res = await fetch(`${baseUrl}/api/cards/card_does_not_exist/resolve-conflict`, {
      method: 'POST',
    });
    assert.equal(res.status, 404);
    const body = (await res.json()) as { error: string };
    assert.match(body.error, /not found/i);
  });

  it('resolves conflict via POST /api/cards/:id/resolve-conflict and rejects duplicate concurrent runs', async () => {
    const slowScript = path.join(tempDir, 'slow-resolve.mjs');
    fs.writeFileSync(slowScript, 'setTimeout(() => process.exit(0), 400);\n', 'utf8');

    await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoPath: tempDir,
        agentCommand: `node ${slowScript}`,
        autoPickDelaySec: 60,
      }),
    });

    const createRes = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Conflicted PR card', column: 'pr_review' }),
    });
    assert.equal(createRes.status, 201);
    const card = (await createRes.json()) as { id: string; column: string };
    assert.equal(card.column, 'pr_review');

    const events: BoardState[] = [];
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });

    const finished = new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error('Timed out waiting for conflict resolution to finish'));
      }, 6000);
      let sawInProgress = false;

      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString()) as { type: string; data: BoardState };
        if (msg.type !== 'state') return;
        events.push(msg.data);
        const updated = msg.data.cards.find((c) => c.id === card.id);
        if (updated?.column === 'in_progress') {
          sawInProgress = true;
        } else if (sawInProgress && updated?.column === 'pr_review') {
          clearTimeout(timeout);
          resolve();
        }
      });
    });

    const firstRes = await fetch(`${baseUrl}/api/cards/${card.id}/resolve-conflict`, {
      method: 'POST',
    });
    assert.equal(firstRes.status, 202);
    const firstBody = (await firstRes.json()) as { ok: boolean; mode: string };
    assert.deepEqual(firstBody, { ok: true, mode: 'resolve_conflict' });

    const duplicateRes = await fetch(`${baseUrl}/api/cards/${card.id}/resolve-conflict`, {
      method: 'POST',
    });
    assert.equal(duplicateRes.status, 409);

    await finished;
    ws.close();

    const transitions: string[] = [];
    for (const snapshot of events) {
      const c = snapshot.cards.find((item) => item.id === card.id);
      if (c && transitions.at(-1) !== c.column) {
        transitions.push(c.column);
      }
    }
    assert.deepEqual(transitions, ['pr_review', 'in_progress', 'pr_review']);

    const finalStateRes = await fetch(`${baseUrl}/api/state`);
    const finalState = (await finalStateRes.json()) as BoardState;
    const finalCard = finalState.cards.find((c) => c.id === card.id);
    assert.equal(finalCard?.agentStatus, 'idle');
    assert.match(finalCard?.comments[0]?.text ?? '', /Resolving merge conflicts/);
    assert.match(finalCard?.comments.at(-1)?.text ?? '', /Merge conflicts resolved \(exit 0\)/);
  });

  it('pins, normalizes, validates, preserves across sync/moves, and explicitly clears prUrl via API', async () => {
    const createRes = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'PR persistence API test', column: 'pr_review' }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as { id: string };

    // Rejects invalid PR URL
    const badRes = await fetch(`${baseUrl}/api/cards/${created.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prUrl: 'javascript:alert(1)' }),
    });
    assert.equal(badRes.status, 400);

    // Pins and canonicalizes GitHub PR URL
    const pinRes = await fetch(`${baseUrl}/api/cards/${created.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prUrl: 'https://github.com/acme/board/pull/51/files?w=1' }),
    });
    assert.equal(pinRes.status, 200);
    const pinned = (await pinRes.json()) as { prUrl?: string };
    assert.equal(pinned.prUrl, 'https://github.com/acme/board/pull/51');

    // Preserves prUrl when moving columns
    const moveRes = await fetch(`${baseUrl}/api/cards/${created.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ column: 'done' }),
    });
    assert.equal(moveRes.status, 200);
    const moved = (await moveRes.json()) as { column: string; prUrl?: string };
    assert.equal(moved.column, 'done');
    assert.equal(moved.prUrl, 'https://github.com/acme/board/pull/51');

    // Preserves prUrl across POST /api/sync and GET /api/state
    const syncRes = await fetch(`${baseUrl}/api/sync`, { method: 'POST' });
    assert.equal(syncRes.status, 200);
    const syncBody = (await syncRes.json()) as { state: BoardState };
    assert.equal(
      syncBody.state.cards.find((c) => c.id === created.id)?.prUrl,
      'https://github.com/acme/board/pull/51',
    );

    const stateRes = await fetch(`${baseUrl}/api/state`);
    const state = (await stateRes.json()) as BoardState;
    assert.equal(
      state.cards.find((c) => c.id === created.id)?.prUrl,
      'https://github.com/acme/board/pull/51',
    );

    // Explicitly clears prUrl with null
    const clearRes = await fetch(`${baseUrl}/api/cards/${created.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prUrl: null }),
    });
    assert.equal(clearRes.status, 200);
    const cleared = (await clearRes.json()) as { prUrl?: string };
    assert.equal(cleared.prUrl, undefined);

    // Captures explicit PR_URL posted in a comment
    const commentRes = await fetch(`${baseUrl}/api/cards/${created.id}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Linked PR\nPR_URL: https://github.com/acme/board/pull/52' }),
    });
    assert.equal(commentRes.status, 201);
    const afterCommentState = (await (await fetch(`${baseUrl}/api/state`)).json()) as BoardState;
    assert.equal(
      afterCommentState.cards.find((c) => c.id === created.id)?.prUrl,
      'https://github.com/acme/board/pull/52',
    );
  });

  it('retains pinned PR URL and hydrates comment PR URLs across a full server restart', async () => {
    const restartTempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-board-restart-test-'));
    const restartDataFile = path.join(restartTempDir, 'state.json');
    const tsxBin = path.join(process.cwd(), 'node_modules', '.bin', 'tsx');
    let restartedChild: ChildProcess | undefined;

    try {
      const seedState: BoardState = {
        config: {
          repoPath: restartTempDir,
          repoPrompt: '',
          agentCommand: 'node -e process.exit(0)',
          autoPickDelaySec: 60,
        },
        cards: [
          {
            id: 'card_pinned',
            title: 'Pinned PR card',
            description: '',
            column: 'pr_review',
            prUrl: 'https://github.com/acme/board/pull/61',
            agentStatus: 'idle',
            comments: [],
            createdAt: '2026-12-28T02:00:00.000Z',
            updatedAt: '2026-12-28T02:00:00.000Z',
          },
          {
            id: 'card_comment_only',
            title: 'Comment PR card',
            description: '',
            column: 'done',
            agentStatus: 'idle',
            comments: [
              {
                id: 'cmt_1',
                author: 'agent',
                text: 'Finished!\nPR_URL: https://github.com/acme/board/pull/62',
                createdAt: '2026-12-28T02:01:00.000Z',
              },
            ],
            createdAt: '2026-12-28T02:00:00.000Z',
            updatedAt: '2026-12-28T02:01:00.000Z',
          },
        ],
      };
      fs.writeFileSync(restartDataFile, JSON.stringify(seedState, null, 2), 'utf8');

      const restartPort = await getFreePort();
      const restartBaseUrl = `http://127.0.0.1:${restartPort}`;
      restartedChild = spawn(tsxBin, ['server/index.ts'], {
        cwd: process.cwd(),
        env: {
          ...process.env,
          PORT: String(restartPort),
          IDEAS_BOARD_DATA_FILE: restartDataFile,
          IDEAS_BOARD_SYNC_INTERVAL_MS: '0',
        },
        stdio: 'pipe',
      });
      await waitForServer(restartBaseUrl);

      const stateRes = await fetch(`${restartBaseUrl}/api/state`);
      assert.equal(stateRes.status, 200);
      const state = (await stateRes.json()) as BoardState;
      assert.equal(
        state.cards.find((c) => c.id === 'card_pinned')?.prUrl,
        'https://github.com/acme/board/pull/61',
      );
      assert.equal(
        state.cards.find((c) => c.id === 'card_comment_only')?.prUrl,
        'https://github.com/acme/board/pull/62',
      );

      // Verify initial WebSocket snapshot also includes both PR URLs
      const wsState = await new Promise<BoardState>((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${restartPort}/ws`);
        const timer = setTimeout(() => {
          ws.close();
          reject(new Error('Timed out waiting for initial WS state'));
        }, 3000);
        ws.once('error', (err) => {
          clearTimeout(timer);
          reject(err);
        });
        ws.once('message', (raw) => {
          clearTimeout(timer);
          ws.close();
          const msg = JSON.parse(raw.toString()) as { type: string; data: BoardState };
          resolve(msg.data);
        });
      });

      assert.equal(
        wsState.cards.find((c) => c.id === 'card_pinned')?.prUrl,
        'https://github.com/acme/board/pull/61',
      );
      assert.equal(
        wsState.cards.find((c) => c.id === 'card_comment_only')?.prUrl,
        'https://github.com/acme/board/pull/62',
      );
    } finally {
      restartedChild?.kill('SIGTERM');
      fs.rmSync(restartTempDir, { recursive: true, force: true });
    }
  });
});
