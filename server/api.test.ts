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

  it('returns the full created card payload and sends it to newly reconnected WebSocket clients', async () => {
    await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoPath: '',
        autoPickDelaySec: 5,
      }),
    });

    const createRes = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Immediate visibility card',
        description: 'Should be returned in POST response',
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as {
      id: string;
      title: string;
      description: string;
      column: string;
      agentStatus: string;
      comments: unknown[];
      createdAt: string;
      updatedAt: string;
    };
    assert.ok(created.id);
    assert.equal(created.title, 'Immediate visibility card');
    assert.equal(created.description, 'Should be returned in POST response');
    assert.equal(created.column, 'triage');
    assert.equal(created.agentStatus, 'idle');
    assert.deepEqual(created.comments, []);
    assert.ok(created.createdAt);
    assert.ok(created.updatedAt);

    // A client that reconnects after card creation receives it in the initial WS snapshot.
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const snapshot = await new Promise<BoardState>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Timed out waiting for WS state')), 3000);
      ws.once('message', (raw) => {
        clearTimeout(timeout);
        const msg = JSON.parse(raw.toString()) as { type: string; data: BoardState };
        resolve(msg.data);
      });
      ws.once('error', (err) => {
        clearTimeout(timeout);
        reject(err);
      });
    });
    ws.close();

    assert.ok(snapshot.cards.some((c) => c.id === created.id));
  });
});
