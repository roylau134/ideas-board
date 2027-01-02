import assert from 'node:assert/strict';
import type { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import type { BoardState } from '../../shared/types.js';
import {
  getFreePort,
  startTestServer,
  stopChildGracefully,
} from '../test-helpers.js';

describe('HTTP API: maxConcurrentCards config, queueing, and queue draining', () => {
  let tempDir: string;
  let port: number;
  let baseUrl: string;
  let child: ChildProcess;

  before(async () => {
    tempDir = fs.mkdtempSync(
      path.join(os.tmpdir(), 'ideas-board-concurrency-api-test-'),
    );
    port = await getFreePort();
    baseUrl = `http://127.0.0.1:${port}`;
    child = await startTestServer({
      port,
      dataFile: path.join(tempDir, 'state.json'),
    });
  });

  after(async () => {
    await stopChildGracefully(child);
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('defaults maxConcurrentCards to 2, normalizes invalid values, queues excess runs, and drains on PUT /api/config', async () => {
    const initialState = (await (
      await fetch(`${baseUrl}/api/state`)
    ).json()) as BoardState;
    assert.equal(initialState.config.maxConcurrentCards, 2);

    const zeroRes = await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ maxConcurrentCards: 0 }),
    });
    assert.equal(zeroRes.status, 200);
    assert.equal(
      ((await zeroRes.json()) as BoardState['config']).maxConcurrentCards,
      1,
    );

    const badRes = await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ maxConcurrentCards: 'invalid' }),
    });
    assert.equal(badRes.status, 200);
    assert.equal(
      ((await badRes.json()) as BoardState['config']).maxConcurrentCards,
      2,
    );

    const workerScript = path.join(tempDir, 'api-worker.cjs');
    fs.writeFileSync(
      workerScript,
      `
const fs = require('node:fs');
const path = require('node:path');
const prompt = process.argv[2] || '';
const match = prompt.match(/Task Title:\\s*(.+)/);
const name = (match ? match[1] : 'unknown').trim();
fs.writeFileSync(path.join(__dirname, name + '.prompt.txt'), prompt, 'utf8');
const releaseFile = path.join(__dirname, name + '.release');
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

    await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoPath: tempDir,
        agentCommand: `node ${workerScript}`,
        autoPickDelaySec: 60,
        autoPickupPaused: true,
        maxConcurrentCards: 2,
        requirePlanApproval: false,
      }),
    });

    const createCard = async (title: string, column = 'todo') => {
      const r = await fetch(`${baseUrl}/api/cards`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, column }),
      });
      return (await r.json()) as { id: string };
    };

    const waitState = async (
      check: (s: BoardState) => boolean,
      label: string,
    ) => {
      const deadline = Date.now() + 6000;
      while (Date.now() < deadline) {
        const s = (await (
          await fetch(`${baseUrl}/api/state`)
        ).json()) as BoardState;
        if (check(s)) return s;
        await new Promise((r) => setTimeout(r, 20));
      }
      throw new Error(`Timed out waiting for API state: ${label}`);
    };

    const c1 = await createCard('api-c1');
    const c2 = await createCard('api-c2');
    const c3 = await createCard('api-c3');
    const c4 = await createCard('api-c4', 'pr_review');
    const c5 = await createCard('api-c5', 'pr_review');

    const commentRes = await fetch(`${baseUrl}/api/cards/${c5.id}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: 'Please preserve this follow-up comment across queueing',
      }),
    });
    assert.equal(commentRes.status, 201);
    const c5Comment = (await commentRes.json()) as { id: string };

    const r1 = await fetch(`${baseUrl}/api/cards/${c1.id}/run`, {
      method: 'POST',
    });
    const r2 = await fetch(`${baseUrl}/api/cards/${c2.id}/run`, {
      method: 'POST',
    });
    const r3 = await fetch(`${baseUrl}/api/cards/${c3.id}/run`, {
      method: 'POST',
    });
    const r4 = await fetch(`${baseUrl}/api/cards/${c4.id}/resolve-conflict`, {
      method: 'POST',
    });
    const r5 = await fetch(`${baseUrl}/api/cards/${c5.id}/continue`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ commentId: c5Comment.id }),
    });

    assert.equal(r1.status, 202);
    assert.equal(r2.status, 202);
    assert.equal(r3.status, 202);
    assert.equal(r4.status, 202);
    assert.equal(r5.status, 202);

    const b1 = (await r1.json()) as { ok: boolean; queued: boolean };
    const b2 = (await r2.json()) as { ok: boolean; queued: boolean };
    const b3 = (await r3.json()) as {
      ok: boolean;
      queued: boolean;
      card: BoardState['cards'][number];
    };
    const b4 = (await r4.json()) as {
      ok: boolean;
      mode: string;
      queued: boolean;
      card: BoardState['cards'][number];
    };
    const b5 = (await r5.json()) as {
      ok: boolean;
      mode: string;
      queued: boolean;
      commentId: string;
      card: BoardState['cards'][number];
    };

    assert.equal(b1.queued, false);
    assert.equal(b2.queued, false);
    assert.equal(b3.queued, true);
    assert.equal(b3.card.agentStatus, 'queued');
    assert.equal(b4.mode, 'resolve_conflict');
    assert.equal(b4.queued, true);
    assert.equal(b4.card.agentStatus, 'queued');
    assert.equal(b5.mode, 'continue');
    assert.equal(b5.queued, true);
    assert.equal(b5.commentId, c5Comment.id);
    assert.equal(b5.card.agentStatus, 'queued');

    // Raising maxConcurrentCards from 2 to 3 drains api-c3 immediately while api-c4 & api-c5 stay queued.
    const raiseRes = await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ maxConcurrentCards: 3 }),
    });
    assert.equal(raiseRes.status, 200);

    await waitState(
      (s) =>
        s.cards.find((c) => c.id === c1.id)?.agentStatus === 'running' &&
        s.cards.find((c) => c.id === c2.id)?.agentStatus === 'running' &&
        s.cards.find((c) => c.id === c3.id)?.agentStatus === 'running' &&
        s.cards.find((c) => c.id === c4.id)?.agentStatus === 'queued' &&
        s.cards.find((c) => c.id === c5.id)?.agentStatus === 'queued',
      'api-c3 started after raising limit to 3',
    );

    // Release api-c1 -> api-c4 should start in resolve_conflict mode.
    fs.writeFileSync(path.join(tempDir, 'api-c1.release'), 'ok', 'utf8');
    await waitState((s) => {
      const card4 = s.cards.find((c) => c.id === c4.id);
      return (
        card4?.agentStatus === 'running' &&
        card4.agentProgress?.mode === 'resolve_conflict'
      );
    }, 'api-c4 running in resolve_conflict mode');

    // Release api-c2 -> api-c5 should start in continue mode with the triggering user comment preserved.
    fs.writeFileSync(path.join(tempDir, 'api-c2.release'), 'ok', 'utf8');
    await waitState((s) => {
      const card5 = s.cards.find((c) => c.id === c5.id);
      return (
        card5?.agentStatus === 'running' &&
        card5.agentProgress?.mode === 'continue'
      );
    }, 'api-c5 running in continue mode');

    // Release remaining workers.
    for (const name of ['api-c3', 'api-c4', 'api-c5']) {
      fs.writeFileSync(path.join(tempDir, `${name}.release`), 'ok', 'utf8');
    }

    await waitState(
      (s) =>
        [c1.id, c2.id, c3.id, c4.id, c5.id].every((id) => {
          const card = s.cards.find((c) => c.id === id);
          return card?.column === 'pr_review' && card.agentStatus === 'idle';
        }),
      'all 5 cards completed',
    );

    const c5Prompt = fs.readFileSync(
      path.join(tempDir, 'api-c5.prompt.txt'),
      'utf8',
    );
    assert.match(c5Prompt, /User Comment to Continue From:/);
    assert.match(
      c5Prompt,
      /Please preserve this follow-up comment across queueing/,
    );
  });
});
