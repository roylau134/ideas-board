import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import WebSocket from 'ws';
import type { BoardState, SyncStatus } from '../shared/types.js';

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
    child = spawn(tsxBin, ['src/server/server.ts'], {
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

  it('stops a running agent when moving a card to cancelled and blocks running or resolving conflicts on cancelled cards', async () => {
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
      body: JSON.stringify({ title: 'Cancel while running', column: 'todo' }),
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
      body: JSON.stringify({ column: 'cancelled' }),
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

    assert.equal(finalCard?.column, 'cancelled');
    assert.equal(finalCard?.agentStatus, 'idle');
    assert.match(finalCard?.comments.at(-1)?.text ?? '', /moved to Cancelled/);

    // Running or resolving conflicts on a cancelled card returns 400
    const runCancelledRes = await fetch(`${baseUrl}/api/cards/${created.id}/run`, {
      method: 'POST',
    });
    assert.equal(runCancelledRes.status, 400);
    const runCancelledBody = (await runCancelledRes.json()) as { ok: boolean; error: string };
    assert.equal(runCancelledBody.ok, false);
    assert.match(runCancelledBody.error, /cancelled/i);

    const resolveCancelledRes = await fetch(
      `${baseUrl}/api/cards/${created.id}/resolve-conflict`,
      { method: 'POST' },
    );
    assert.equal(resolveCancelledRes.status, 400);
    const resolveCancelledBody = (await resolveCancelledRes.json()) as {
      ok: boolean;
      error: string;
    };
    assert.equal(resolveCancelledBody.ok, false);
    assert.match(resolveCancelledBody.error, /cancelled/i);

    // Moving a queued card to cancelled immediately resets it to idle
    const queuedCreateRes = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Cancel while queued', column: 'todo' }),
    });
    const queuedCard = (await queuedCreateRes.json()) as BoardState['cards'][number];
    assert.equal(queuedCard.column, 'todo');

    const cancelQueuedRes = await fetch(`${baseUrl}/api/cards/${queuedCard.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ column: 'cancelled' }),
    });
    assert.equal(cancelQueuedRes.status, 200);
    const cancelledQueuedCard = (await cancelQueuedRes.json()) as BoardState['cards'][number];
    assert.equal(cancelledQueuedCard.column, 'cancelled');
    assert.equal(cancelledQueuedCard.agentStatus, 'idle');

    // Creating a card directly in cancelled stays idle and does not move forward
    const directCancelledRes = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Created cancelled', column: 'cancelled' }),
    });
    assert.equal(directCancelledRes.status, 201);
    const directCancelled = (await directCancelledRes.json()) as BoardState['cards'][number];
    assert.equal(directCancelled.column, 'cancelled');
    assert.equal(directCancelled.agentStatus, 'idle');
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
    const firstBody = (await firstRes.json()) as {
      ok: boolean;
      mode: string;
      card: BoardState['cards'][number];
    };
    assert.equal(firstBody.ok, true);
    assert.equal(firstBody.mode, 'resolve_conflict');
    assert.equal(firstBody.card.id, card.id);
    assert.equal(firstBody.card.column, 'in_progress');
    assert.equal(firstBody.card.agentStatus, 'running');
    assert.equal(firstBody.card.agentProgress?.mode, 'resolve_conflict');
    assert.match(firstBody.card.comments[0]?.text ?? '', /Resolving merge conflicts/);

    const duplicateRes = await fetch(`${baseUrl}/api/cards/${card.id}/resolve-conflict`, {
      method: 'POST',
    });
    assert.equal(duplicateRes.status, 409);
    const duplicateBody = (await duplicateRes.json()) as {
      error: string;
      card?: BoardState['cards'][number];
    };
    assert.match(duplicateBody.error, /already running/i);
    assert.equal(duplicateBody.card?.id, card.id);
    assert.equal(duplicateBody.card?.agentStatus, 'running');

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

  it('returns 400 with error details and updated card when resolving conflict with invalid repoPath', async () => {
    await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoPath: path.join(tempDir, 'does-not-exist-repo'),
        agentCommand: 'node -e process.exit(0)',
        autoPickDelaySec: 60,
      }),
    });

    const createRes = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Broken repo resolve conflict card', column: 'pr_review' }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as { id: string };

    const res = await fetch(`${baseUrl}/api/cards/${created.id}/resolve-conflict`, {
      method: 'POST',
    });
    assert.equal(res.status, 400);
    const body = (await res.json()) as {
      ok: boolean;
      error: string;
      card: BoardState['cards'][number];
    };
    assert.equal(body.ok, false);
    assert.match(body.error, /invalid or missing local repo path/i);
    assert.equal(body.card.id, created.id);
    assert.equal(body.card.column, 'pr_review');
    assert.equal(body.card.agentStatus, 'error');
    assert.match(body.card.comments.at(-1)?.text ?? '', /invalid or missing local repo path/i);

    // Empty agentCommand also returns 400 cleanly instead of wedging in running state
    await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoPath: tempDir,
        agentCommand: '   ',
        autoPickDelaySec: 60,
      }),
    });

    const emptyCmdRes = await fetch(`${baseUrl}/api/cards/${created.id}/resolve-conflict`, {
      method: 'POST',
    });
    assert.equal(emptyCmdRes.status, 400);
    const emptyCmdBody = (await emptyCmdRes.json()) as {
      ok: boolean;
      error: string;
      card: BoardState['cards'][number];
    };
    assert.equal(emptyCmdBody.ok, false);
    assert.match(emptyCmdBody.error, /agent CLI command is empty/i);
    assert.equal(emptyCmdBody.card.agentStatus, 'error');

    await fetch(`${baseUrl}/api/cards/${created.id}`, { method: 'DELETE' });
  });

  it('streams live agentProgress updates over WebSocket and persists them in /api/state', async () => {
    const progressScript = path.join(tempDir, 'progress-api-agent.mjs');
    fs.writeFileSync(
      progressScript,
      [
        `console.log(JSON.stringify({ type: 'init', model: 'Gemini Neon' }));`,
        `setTimeout(() => {`,
        `  console.log(JSON.stringify({ type: 'tool_use', tool_name: 'edit_file', parameters: { Path: 'src/App.tsx' } }));`,
        `}, 40);`,
        `setTimeout(() => {`,
        `  console.log(JSON.stringify({ type: 'result', status: 'success', result: 'Updated UI' }));`,
        `  process.exit(0);`,
        `}, 100);`,
      ].join('\n'),
      'utf8',
    );

    await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoPath: tempDir,
        agentCommand: `node ${progressScript}`,
        autoPickDelaySec: 60,
        autoPickupPaused: false,
      }),
    });

    const createRes = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Progress streaming card', column: 'todo' }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as { id: string };

    const seenPhases: string[] = [];
    let sawToolActivity = false;

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });

    const done = new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error('Timed out waiting for progress streaming completion'));
      }, 6000);

      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString()) as { type: string; data: BoardState };
        if (msg.type !== 'state') return;
        const card = msg.data.cards.find((c) => c.id === created.id);
        const progress = card?.agentProgress;
        if (progress) {
          if (seenPhases.at(-1) !== progress.phase) {
            seenPhases.push(progress.phase);
          }
          if (progress.currentActivity.includes('edit_file: src/App.tsx')) {
            sawToolActivity = true;
          }
        }
        if (card?.column === 'pr_review' && card.agentStatus === 'idle') {
          clearTimeout(timeout);
          resolve();
        }
      });
    });

    const runRes = await fetch(`${baseUrl}/api/cards/${created.id}/run`, { method: 'POST' });
    assert.equal(runRes.status, 202);
    await done;
    ws.close();

    assert.equal(sawToolActivity, true, 'expected tool_use activity over WebSocket');
    assert.ok(seenPhases.includes('tool_use'), `expected tool_use phase in ${JSON.stringify(seenPhases)}`);
    assert.equal(seenPhases.at(-1), 'completed');

    const finalState = (await (await fetch(`${baseUrl}/api/state`)).json()) as BoardState;
    const finalCard = finalState.cards.find((c) => c.id === created.id);
    assert.ok(finalCard?.agentProgress);
    assert.equal(finalCard.agentProgress.phase, 'completed');
    assert.equal(finalCard.agentProgress.eventCount, 3);
    assert.ok(finalCard.agentProgress.finishedAt);
    assert.match(finalCard.comments[0]?.text ?? '', /🔧 edit_file: src\/App\.tsx/);
  });

  it('pauses and resumes LLM auto-pickup via POST /api/pickup and PUT /api/config', async () => {
    await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoPath: tempDir,
        agentCommand: 'node -e process.exit(0)',
        autoPickDelaySec: 1,
        autoPickupPaused: false,
      }),
    });

    // Rejects non-boolean paused payload
    const badRes = await fetch(`${baseUrl}/api/pickup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paused: 'yes' }),
    });
    assert.equal(badRes.status, 400);

    // Pause pickup via POST /api/pickup and verify WS state broadcast
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });

    const pausedBroadcast = new Promise<BoardState>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Timed out waiting for pause broadcast')), 3000);
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString()) as { type: string; data: BoardState };
        if (msg.type === 'state' && msg.data.config.autoPickupPaused) {
          clearTimeout(timeout);
          resolve(msg.data);
        }
      });
    });

    const pauseRes = await fetch(`${baseUrl}/api/pickup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paused: true }),
    });
    assert.equal(pauseRes.status, 200);
    const pauseBody = (await pauseRes.json()) as {
      ok: boolean;
      autoPickupPaused: boolean;
      config: { autoPickupPaused: boolean };
    };
    assert.equal(pauseBody.ok, true);
    assert.equal(pauseBody.autoPickupPaused, true);
    assert.equal(pauseBody.config.autoPickupPaused, true);
    const broadcasted = await pausedBroadcast;
    assert.equal(broadcasted.config.autoPickupPaused, true);
    ws.close();

    // Creating a card in TODO while paused must NOT auto-pick it up
    const todoCreateRes = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Wait in TODO while paused', column: 'todo' }),
    });
    assert.equal(todoCreateRes.status, 201);
    const todoCard = (await todoCreateRes.json()) as { id: string; agentStatus: string };
    assert.equal(todoCard.agentStatus, 'idle');

    // Manual run still works while paused
    const manualCreateRes = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Manual fix while paused', column: 'pr_review' }),
    });
    const manualCard = (await manualCreateRes.json()) as { id: string };
    const manualRunRes = await fetch(`${baseUrl}/api/cards/${manualCard.id}/run`, {
      method: 'POST',
    });
    assert.equal(manualRunRes.status, 202);

    // Wait > autoPickDelaySec (1s) and verify the TODO card is still waiting in TODO
    await new Promise((r) => setTimeout(r, 1300));
    const midState = (await (await fetch(`${baseUrl}/api/state`)).json()) as BoardState;
    const stillTodo = midState.cards.find((c) => c.id === todoCard.id);
    assert.equal(stillTodo?.column, 'todo');
    assert.equal(stillTodo?.agentStatus, 'idle');
    const finishedManual = midState.cards.find((c) => c.id === manualCard.id);
    assert.equal(finishedManual?.column, 'pr_review');
    assert.equal(finishedManual?.agentStatus, 'idle');
    assert.ok((finishedManual?.comments.length ?? 0) >= 2);

    // Resume via POST /api/pickup (toggle with empty body -> false) and verify waiting TODO card gets picked up
    const resumeRes = await fetch(`${baseUrl}/api/pickup`, { method: 'POST' });
    assert.equal(resumeRes.status, 200);
    const resumeBody = (await resumeRes.json()) as {
      ok: boolean;
      autoPickupPaused: boolean;
      scheduledCardIds: string[];
    };
    assert.equal(resumeBody.ok, true);
    assert.equal(resumeBody.autoPickupPaused, false);
    assert.ok(resumeBody.scheduledCardIds.includes(todoCard.id));

    const deadline = Date.now() + 5000;
    let resumedCard: BoardState['cards'][number] | undefined;
    while (Date.now() < deadline) {
      const s = (await (await fetch(`${baseUrl}/api/state`)).json()) as BoardState;
      resumedCard = s.cards.find((c) => c.id === todoCard.id);
      if (resumedCard?.column === 'pr_review') break;
      await new Promise((r) => setTimeout(r, 40));
    }
    assert.equal(resumedCard?.column, 'pr_review');
    assert.equal(resumedCard?.agentStatus, 'idle');

    // Also verify PUT /api/config can pause and resume cleanly
    const cfgPauseRes = await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ autoPickupPaused: true }),
    });
    assert.equal(cfgPauseRes.status, 200);
    assert.equal(((await cfgPauseRes.json()) as { autoPickupPaused: boolean }).autoPickupPaused, true);

    const cfgResumeRes = await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ autoPickupPaused: false }),
    });
    assert.equal(cfgResumeRes.status, 200);
    assert.equal(((await cfgResumeRes.json()) as { autoPickupPaused: boolean }).autoPickupPaused, false);
  });

  it('captures explicit PR_URL from comments and exposes POST /api/cards/:id/sync', async () => {
    const missingSyncRes = await fetch(`${baseUrl}/api/cards/missing-card/sync`, { method: 'POST' });
    assert.equal(missingSyncRes.status, 404);

    const createRes = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'PR comment capture card', column: 'pr_review' }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as { id: string };

    const commentRes = await fetch(`${baseUrl}/api/cards/${created.id}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: 'Linked manually\nPR_URL: https://github.com/acme/repo/pull/91/files',
      }),
    });
    assert.equal(commentRes.status, 201);

    const stateAfterComment = (await (await fetch(`${baseUrl}/api/state`)).json()) as BoardState;
    const cardAfterComment = stateAfterComment.cards.find((c) => c.id === created.id);
    assert.equal(cardAfterComment?.prUrl, 'https://github.com/acme/repo/pull/91');

    // Sync a card without a PR URL so no external gh call is required.
    const noPrRes = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'No PR card', column: 'pr_review' }),
    });
    assert.equal(noPrRes.status, 201);
    const noPrCard = (await noPrRes.json()) as { id: string };

    const syncCardRes = await fetch(`${baseUrl}/api/cards/${noPrCard.id}/sync`, { method: 'POST' });
    assert.equal(syncCardRes.status, 200);
    const syncBody = (await syncCardRes.json()) as {
      ok: boolean;
      checkedRepos: number;
      card: { id: string };
      syncStatus: SyncStatus;
    };
    assert.equal(syncBody.ok, true);
    assert.equal(syncBody.checkedRepos, 0);
    assert.equal(syncBody.card.id, noPrCard.id);
    assert.equal(syncBody.syncStatus.status, 'ok');

    await fetch(`${baseUrl}/api/cards/${created.id}`, { method: 'DELETE' });
    await fetch(`${baseUrl}/api/cards/${noPrCard.id}`, { method: 'DELETE' });
  });
});

describe('Server hot reload & restart agent catch-back integration', () => {
  async function stopChildGracefully(proc: ChildProcess | undefined): Promise<number | null> {
    if (!proc) return null;
    if (proc.exitCode !== null) return proc.exitCode;
    return await new Promise<number | null>((resolve) => {
      const timer = setTimeout(() => {
        try {
          proc.kill('SIGKILL');
        } catch {
          // ignore
        }
      }, 3000);
      proc.once('exit', (code) => {
        clearTimeout(timer);
        resolve(code);
      });
      proc.kill('SIGTERM');
    });
  }

  it('catches back a running agent across server restart, streams live output, rejects duplicate runs, and finishes to pr_review', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-board-reload-test-'));
    const dataFile = path.join(tempDir, 'state.json');
    const port = await getFreePort();
    const baseUrl = `http://127.0.0.1:${port}`;
    const tsxBin = path.join(process.cwd(), 'node_modules', '.bin', 'tsx');

    const startServer = async () => {
      const proc = spawn(tsxBin, ['src/server/server.ts'], {
        cwd: process.cwd(),
        env: {
          ...process.env,
          PORT: String(port),
          IDEAS_BOARD_DATA_FILE: dataFile,
          IDEAS_BOARD_SYNC_INTERVAL_MS: '0',
        },
        stdio: 'pipe',
      });
      await waitForServer(baseUrl);
      return proc;
    };

    let srv1: ChildProcess | undefined;
    let srv2: ChildProcess | undefined;

    try {
      srv1 = await startServer();

      const gateFile = path.join(tempDir, 'gate.txt');
      const agentScript = path.join(tempDir, 'reload-agent.mjs');
      fs.writeFileSync(
        agentScript,
        [
          `import fs from 'node:fs';`,
          `console.log(JSON.stringify({ type: 'init', model: 'HotReloadModel' }));`,
          `console.log(JSON.stringify({ type: 'tool_use', tool_name: 'read_file', parameters: { Path: 'src/server/agent.ts' } }));`,
          `const timer = setInterval(() => {`,
          `  if (fs.existsSync(${JSON.stringify(gateFile)})) {`,
          `    clearInterval(timer);`,
          `    console.log(JSON.stringify({ type: 'tool_use', tool_name: 'run_command', parameters: { CommandLine: 'npm test' } }));`,
          `    setTimeout(() => {`,
          `      console.log(JSON.stringify({ type: 'result', status: 'success', result: 'Completed seamlessly\\nPR_URL: https://github.com/acme/ideas-board/pull/555' }));`,
          `      process.exit(0);`,
          `    }, 100);`,
          `  }`,
          `}, 25);`,
        ].join('\n'),
        'utf8',
      );

      await fetch(`${baseUrl}/api/config`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          repoPath: tempDir,
          agentCommand: `node ${agentScript}`,
          autoPickDelaySec: 60,
          autoPickupPaused: true,
        }),
      });

      const createRes = await fetch(`${baseUrl}/api/cards`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Hot reload survivor card', column: 'todo' }),
      });
      assert.equal(createRes.status, 201);
      const created = (await createRes.json()) as { id: string };

      const runRes = await fetch(`${baseUrl}/api/cards/${created.id}/run`, { method: 'POST' });
      assert.equal(runRes.status, 202);

      // Wait until pre-reload activity is persisted.
      const preDeadline = Date.now() + 5000;
      while (Date.now() < preDeadline) {
        const s = (await (await fetch(`${baseUrl}/api/state`)).json()) as BoardState;
        const c = s.cards.find((item) => item.id === created.id);
        if (c?.agentStatus === 'running' && c.agentProgress?.currentActivity.includes('agent.ts')) {
          break;
        }
        await new Promise((r) => setTimeout(r, 30));
      }

      // Gracefully stop server #1 (same SIGTERM that tsx watch sends on hot reload).
      const exitCode = await stopChildGracefully(srv1);
      srv1 = undefined;
      assert.equal(exitCode, 0);

      // Start server #2 on the exact same port & data file.
      srv2 = await startServer();

      const afterRestartState = (await (await fetch(`${baseUrl}/api/state`)).json()) as BoardState;
      const reattached = afterRestartState.cards.find((c) => c.id === created.id);
      assert.equal(reattached?.column, 'in_progress');
      assert.equal(reattached?.agentStatus, 'running');
      assert.ok(reattached?.agentProgress?.reattachedAt, 'expected reattachedAt timestamp');

      // Duplicate run must be rejected with 409 because server #2 caught back the running agent.
      const dupRes = await fetch(`${baseUrl}/api/cards/${created.id}/run`, { method: 'POST' });
      assert.equal(dupRes.status, 409);

      // Subscribe via WS on server #2 and release the gate file.
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      await new Promise<void>((resolve, reject) => {
        ws.once('open', () => resolve());
        ws.once('error', reject);
      });

      let sawPostReloadTool = false;
      const done = new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(new Error('Timed out waiting for reattached agent completion')),
          6000,
        );
        ws.on('message', (raw) => {
          const msg = JSON.parse(raw.toString()) as { type: string; data: BoardState };
          if (msg.type !== 'state') return;
          const card = msg.data.cards.find((c) => c.id === created.id);
          if (card?.agentProgress?.currentActivity.includes('npm test')) {
            sawPostReloadTool = true;
          }
          if (card?.column === 'pr_review' && card.agentStatus === 'idle') {
            clearTimeout(timeout);
            resolve();
          }
        });
      });

      fs.writeFileSync(gateFile, 'go', 'utf8');
      await done;
      ws.close();

      assert.equal(sawPostReloadTool, true, 'expected live post-reload tool update over WebSocket');

      const finalState = (await (await fetch(`${baseUrl}/api/state`)).json()) as BoardState;
      const finalCard = finalState.cards.find((c) => c.id === created.id);
      assert.equal(finalCard?.column, 'pr_review');
      assert.equal(finalCard?.agentStatus, 'idle');
      assert.equal(finalCard?.prUrl, 'https://github.com/acme/ideas-board/pull/555');
      assert.match(finalCard?.comments[0]?.text ?? '', /read_file: src\/server\/agent\.ts/);
      assert.match(finalCard?.comments[0]?.text ?? '', /run_command: npm test/);
    } finally {
      await stopChildGracefully(srv1);
      await stopChildGracefully(srv2);
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('catches back a running agent during a real tsx watch hot reload and supports stopping it', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-board-tsx-watch-test-'));
    const dataFile = path.join(tempDir, 'state.json');
    const port = await getFreePort();
    const baseUrl = `http://127.0.0.1:${port}`;
    const tsxBin = path.join(process.cwd(), 'node_modules', '.bin', 'tsx');
    const serverEntryAbs = path.join(process.cwd(), 'src/server/server.ts');

    const triggerFile = path.join(tempDir, 'reload-trigger.ts');
    const wrapperEntry = path.join(tempDir, 'watch-entry.ts');
    fs.writeFileSync(triggerFile, 'export const reloadVersion = 1;\n', 'utf8');
    fs.writeFileSync(
      wrapperEntry,
      `import { reloadVersion } from './reload-trigger.ts';\nvoid reloadVersion;\nimport ${JSON.stringify(serverEntryAbs)};\n`,
      'utf8',
    );

    const watchProc = spawn(tsxBin, ['watch', '--clear-screen=false', wrapperEntry], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        PORT: String(port),
        IDEAS_BOARD_DATA_FILE: dataFile,
        IDEAS_BOARD_SYNC_INTERVAL_MS: '0',
      },
      stdio: 'pipe',
    });

    let stdoutLog = '';
    watchProc.stdout?.on('data', (chunk: Buffer) => {
      stdoutLog += chunk.toString('utf8');
    });

    try {
      await waitForServer(baseUrl);

      await fetch(`${baseUrl}/api/config`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          repoPath: tempDir,
          agentCommand: "node -e console.log('WATCH_AGENT_ALIVE');setInterval(()=>{},1000)",
          autoPickDelaySec: 60,
          autoPickupPaused: true,
        }),
      });

      const createRes = await fetch(`${baseUrl}/api/cards`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'tsx watch reload card', column: 'todo' }),
      });
      const created = (await createRes.json()) as { id: string };

      const runRes = await fetch(`${baseUrl}/api/cards/${created.id}/run`, { method: 'POST' });
      assert.equal(runRes.status, 202);

      const readyDeadline = Date.now() + 5000;
      while (Date.now() < readyDeadline) {
        const s = (await (await fetch(`${baseUrl}/api/state`)).json()) as BoardState;
        const c = s.cards.find((item) => item.id === created.id);
        if (c?.comments.some((cmt) => cmt.text.includes('WATCH_AGENT_ALIVE'))) break;
        await new Promise((r) => setTimeout(r, 30));
      }

      // Trigger a real tsx watch reload by editing the imported file.
      fs.writeFileSync(triggerFile, 'export const reloadVersion = 2;\n', 'utf8');

      const reattachDeadline = Date.now() + 8000;
      let reattachedCard: BoardState['cards'][number] | undefined;
      while (Date.now() < reattachDeadline) {
        try {
          const res = await fetch(`${baseUrl}/api/state`);
          if (res.ok) {
            const s = (await res.json()) as BoardState;
            const c = s.cards.find((item) => item.id === created.id);
            if (c?.agentStatus === 'running' && c.agentProgress?.reattachedAt) {
              reattachedCard = c;
              break;
            }
          }
        } catch {
          // Server is mid-reload; keep polling.
        }
        await new Promise((r) => setTimeout(r, 50));
      }

      assert.ok(
        reattachedCard,
        `expected tsx watch reload to reattach running card; stdout=${stdoutLog}`,
      );
      assert.equal(reattachedCard.column, 'in_progress');
      assert.equal(reattachedCard.agentStatus, 'running');
      assert.ok(reattachedCard.agentProgress?.reattachedAt);

      // Kill the reattached agent through the reloaded server.
      const stopRes = await fetch(`${baseUrl}/api/cards/${created.id}/stop`, { method: 'POST' });
      assert.equal(stopRes.status, 200);
      assert.deepEqual(await stopRes.json(), { ok: true, stopped: true });

      const stopDeadline = Date.now() + 5000;
      let stoppedCard: BoardState['cards'][number] | undefined;
      while (Date.now() < stopDeadline) {
        const s = (await (await fetch(`${baseUrl}/api/state`)).json()) as BoardState;
        stoppedCard = s.cards.find((item) => item.id === created.id);
        if (stoppedCard?.agentStatus === 'idle') break;
        await new Promise((r) => setTimeout(r, 40));
      }

      assert.equal(stoppedCard?.agentStatus, 'idle');
      assert.equal(stoppedCard?.agentProgress?.phase, 'stopped');
      assert.match(stoppedCard?.comments.at(-1)?.text ?? '', /Agent stopped by user/);
    } finally {
      await stopChildGracefully(watchProc);
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});

describe('Chalice-style repository filing and entrypoints', () => {
  it('organizes source code under src/app, src/server, and src/shared with colocated tests', () => {
    const repoRoot = process.cwd();

    assert.equal(fs.existsSync(path.join(repoRoot, 'server')), false);
    assert.equal(fs.existsSync(path.join(repoRoot, 'src/app/main.tsx')), true);
    assert.equal(fs.existsSync(path.join(repoRoot, 'src/app/App.tsx')), true);
    assert.equal(fs.existsSync(path.join(repoRoot, 'src/app/App.test.ts')), true);
    assert.equal(fs.existsSync(path.join(repoRoot, 'src/server/server.ts')), true);
    assert.equal(fs.existsSync(path.join(repoRoot, 'src/server/server.test.ts')), true);
    assert.equal(fs.existsSync(path.join(repoRoot, 'src/shared/types.ts')), true);
    assert.equal(fs.existsSync(path.join(repoRoot, 'src/shared/progress.ts')), true);
    assert.equal(fs.existsSync(path.join(repoRoot, 'src/shared/progress.test.ts')), true);

    const srcEntries = fs.readdirSync(path.join(repoRoot, 'src')).sort();
    assert.deepEqual(srcEntries, ['app', 'server', 'shared']);

    const indexHtml = fs.readFileSync(path.join(repoRoot, 'index.html'), 'utf8');
    assert.match(indexHtml, /src="\/src\/app\/main\.tsx"/);

    const pkg = JSON.parse(
      fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'),
    ) as { scripts: Record<string, string> };
    assert.equal(pkg.scripts.server, 'tsx src/server/server.ts');
    assert.equal(pkg.scripts['server:dev'], 'tsx watch src/server/server.ts');
    assert.match(pkg.scripts.test, /src\/\*\*\/\*\.test\.ts/);
  });
});
