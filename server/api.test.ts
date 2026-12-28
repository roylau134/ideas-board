import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import WebSocket from 'ws';
import type { BoardState } from '../src/types.js';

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
});
