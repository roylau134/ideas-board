import assert from 'node:assert/strict';
import type { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import WebSocket from 'ws';

import type { BoardState } from '../shared/types.js';

import {
  getFreePort,
  startTestServer,
  stopChildGracefully,
} from './test-helpers.js';

function collectFilesRecursive(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFilesRecursive(fullPath));
    } else if (entry.isFile()) {
      results.push(fullPath);
    }
  }
  return results;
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
    child = await startTestServer({
      port,
      dataFile: path.join(tempDir, 'state.json'),
    });
  });

  after(async () => {
    await stopChildGracefully(child);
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
        requirePlanApproval: false,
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
        const msg = JSON.parse(raw.toString()) as {
          type: string;
          data: BoardState;
        };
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
      body: JSON.stringify({
        title: 'API test task',
        description: 'Verify triage flow',
      }),
    });
    assert.equal(res.status, 201);
    const card = (await res.json()) as {
      id: string;
      column: string;
      agentStatus: string;
    };
    createdId = card.id;
    assert.equal(card.column, 'triage');
    assert.equal(card.agentStatus, 'queued');

    if (
      !events.some((s) =>
        s.cards.some((c) => c.id === createdId && c.column === 'pr_review'),
      )
    ) {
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
    assert.deepEqual(transitions, [
      'triage',
      'todo',
      'in_progress',
      'pr_review',
    ]);
  });

  it('cancels pending triage promotion when a card is deleted', async () => {
    await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoPath: tempDir,
        agentCommand: 'node -e process.exit(0)',
        autoPickDelaySec: 1,
        requirePlanApproval: false,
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

    const delRes = await fetch(`${baseUrl}/api/cards/${created.id}`, {
      method: 'DELETE',
    });
    assert.equal(delRes.status, 200);

    await new Promise((r) => setTimeout(r, 1200));
    const stateRes = await fetch(`${baseUrl}/api/state`);
    const state = (await stateRes.json()) as BoardState;
    assert.equal(
      state.cards.find((c) => c.id === created.id),
      undefined,
    );
  });

  it('stops a running agent via POST /api/cards/:id/stop and handles errors', async () => {
    const notFoundRes = await fetch(`${baseUrl}/api/cards/missing-id/stop`, {
      method: 'POST',
    });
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

    const cancelRes = await fetch(`${baseUrl}/api/cards/${created.id}/stop`, {
      method: 'POST',
    });
    assert.equal(cancelRes.status, 200);
    assert.deepEqual(await cancelRes.json(), { ok: true, stopped: true });

    const idleRes = await fetch(`${baseUrl}/api/cards/${created.id}/stop`, {
      method: 'POST',
    });
    assert.equal(idleRes.status, 200);
    assert.deepEqual(await idleRes.json(), { ok: true, stopped: false });

    const runRes = await fetch(`${baseUrl}/api/cards/${created.id}/run`, {
      method: 'POST',
    });
    assert.equal(runRes.status, 202);

    const startedDeadline = Date.now() + 4000;
    while (Date.now() < startedDeadline) {
      const s = (await (
        await fetch(`${baseUrl}/api/state`)
      ).json()) as BoardState;
      if (s.cards.find((c) => c.id === created.id)?.agentStatus === 'running')
        break;
      await new Promise((r) => setTimeout(r, 25));
    }

    const killRes = await fetch(`${baseUrl}/api/cards/${created.id}/stop`, {
      method: 'POST',
    });
    assert.equal(killRes.status, 200);
    assert.deepEqual(await killRes.json(), { ok: true, stopped: true });

    const stoppedDeadline = Date.now() + 4000;
    let finalCard: BoardState['cards'][number] | undefined;
    while (Date.now() < stoppedDeadline) {
      const s = (await (
        await fetch(`${baseUrl}/api/state`)
      ).json()) as BoardState;
      finalCard = s.cards.find((c) => c.id === created.id);
      if (finalCard?.agentStatus === 'idle') break;
      await new Promise((r) => setTimeout(r, 25));
    }

    assert.equal(finalCard?.agentStatus, 'idle');
    assert.equal(finalCard?.column, 'in_progress');
    assert.match(
      finalCard?.comments.at(-1)?.text ?? '',
      /Agent stopped by user/,
    );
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
      body: JSON.stringify({
        title: 'Move to done while running',
        column: 'todo',
      }),
    });
    const created = (await createRes.json()) as { id: string };

    await fetch(`${baseUrl}/api/cards/${created.id}/run`, { method: 'POST' });
    const startedDeadline = Date.now() + 4000;
    while (Date.now() < startedDeadline) {
      const s = (await (
        await fetch(`${baseUrl}/api/state`)
      ).json()) as BoardState;
      if (s.cards.find((c) => c.id === created.id)?.agentStatus === 'running')
        break;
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
      const s = (await (
        await fetch(`${baseUrl}/api/state`)
      ).json()) as BoardState;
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
      const s = (await (
        await fetch(`${baseUrl}/api/state`)
      ).json()) as BoardState;
      if (s.cards.find((c) => c.id === created.id)?.agentStatus === 'running')
        break;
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
      const s = (await (
        await fetch(`${baseUrl}/api/state`)
      ).json()) as BoardState;
      finalCard = s.cards.find((c) => c.id === created.id);
      if (finalCard?.agentStatus === 'idle') break;
      await new Promise((r) => setTimeout(r, 25));
    }

    assert.equal(finalCard?.column, 'cancelled');
    assert.equal(finalCard?.agentStatus, 'idle');
    assert.match(finalCard?.comments.at(-1)?.text ?? '', /moved to Cancelled/);

    // Running or resolving conflicts on a cancelled card returns 400
    const runCancelledRes = await fetch(
      `${baseUrl}/api/cards/${created.id}/run`,
      {
        method: 'POST',
      },
    );
    assert.equal(runCancelledRes.status, 400);
    const runCancelledBody = (await runCancelledRes.json()) as {
      ok: boolean;
      error: string;
    };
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
    const queuedCard =
      (await queuedCreateRes.json()) as BoardState['cards'][number];
    assert.equal(queuedCard.column, 'todo');

    const cancelQueuedRes = await fetch(
      `${baseUrl}/api/cards/${queuedCard.id}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ column: 'cancelled' }),
      },
    );
    assert.equal(cancelQueuedRes.status, 200);
    const cancelledQueuedCard =
      (await cancelQueuedRes.json()) as BoardState['cards'][number];
    assert.equal(cancelledQueuedCard.column, 'cancelled');
    assert.equal(cancelledQueuedCard.agentStatus, 'idle');

    // Creating a card directly in cancelled stays idle and does not move forward
    const directCancelledRes = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Created cancelled', column: 'cancelled' }),
    });
    assert.equal(directCancelledRes.status, 201);
    const directCancelled =
      (await directCancelledRes.json()) as BoardState['cards'][number];
    assert.equal(directCancelled.column, 'cancelled');
    assert.equal(directCancelled.agentStatus, 'idle');
  });

  it('returns 404 when resolving conflict for an unknown card', async () => {
    const res = await fetch(
      `${baseUrl}/api/cards/card_does_not_exist/resolve-conflict`,
      {
        method: 'POST',
      },
    );
    assert.equal(res.status, 404);
    const body = (await res.json()) as { error: string };
    assert.match(body.error, /not found/i);
  });

  it('resolves conflict via POST /api/cards/:id/resolve-conflict and rejects duplicate concurrent runs', async () => {
    const slowScript = path.join(tempDir, 'slow-resolve.mjs');
    fs.writeFileSync(
      slowScript,
      'setTimeout(() => process.exit(0), 400);\n',
      'utf8',
    );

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
      body: JSON.stringify({
        title: 'Conflicted PR card',
        column: 'pr_review',
      }),
    });
    assert.equal(createRes.status, 201);
    const card = (await createRes.json()) as { id: string; column: string };
    assert.equal(card.column, 'pr_review');

    const events: BoardState[] = [];
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);

    let sawInProgress = false;
    let resolveInitialState!: () => void;
    const initialStateReceived = new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error('Timed out waiting for initial WebSocket state'));
      }, 6000);
      resolveInitialState = () => {
        clearTimeout(timeout);
        resolve();
      };
    });

    let resolveFinished!: () => void;
    const finished = new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(
          new Error('Timed out waiting for conflict resolution to finish'),
        );
      }, 6000);
      resolveFinished = () => {
        clearTimeout(timeout);
        resolve();
      };
    });

    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString()) as {
        type: string;
        data: BoardState;
      };
      if (msg.type !== 'state') return;
      events.push(msg.data);
      const updated = msg.data.cards.find((c) => c.id === card.id);
      if (events.length === 1) {
        resolveInitialState();
      }
      if (updated?.column === 'in_progress') {
        sawInProgress = true;
      } else if (sawInProgress && updated?.column === 'pr_review') {
        resolveFinished();
      }
    });

    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });
    await initialStateReceived;

    const firstRes = await fetch(
      `${baseUrl}/api/cards/${card.id}/resolve-conflict`,
      {
        method: 'POST',
      },
    );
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
    assert.match(
      firstBody.card.comments[0]?.text ?? '',
      /Resolving merge conflicts/,
    );

    const duplicateRes = await fetch(
      `${baseUrl}/api/cards/${card.id}/resolve-conflict`,
      {
        method: 'POST',
      },
    );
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
    assert.match(
      finalCard?.comments[0]?.text ?? '',
      /Resolving merge conflicts/,
    );
    assert.match(
      finalCard?.comments.at(-1)?.text ?? '',
      /Merge conflicts resolved \(exit 0\)/,
    );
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
      body: JSON.stringify({
        title: 'Broken repo resolve conflict card',
        column: 'pr_review',
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as { id: string };

    const res = await fetch(
      `${baseUrl}/api/cards/${created.id}/resolve-conflict`,
      {
        method: 'POST',
      },
    );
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
    assert.match(
      body.card.comments.at(-1)?.text ?? '',
      /invalid or missing local repo path/i,
    );

    await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoPath: tempDir,
        agentCommand: '   ',
        autoPickDelaySec: 60,
      }),
    });

    const emptyCmdRes = await fetch(
      `${baseUrl}/api/cards/${created.id}/resolve-conflict`,
      {
        method: 'POST',
      },
    );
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
        requirePlanApproval: false,
      }),
    });

    const createRes = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Progress streaming card',
        column: 'todo',
      }),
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
        reject(
          new Error('Timed out waiting for progress streaming completion'),
        );
      }, 6000);

      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString()) as {
          type: string;
          data: BoardState;
        };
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

    const runRes = await fetch(`${baseUrl}/api/cards/${created.id}/run`, {
      method: 'POST',
    });
    assert.equal(runRes.status, 202);
    await done;
    ws.close();

    assert.equal(
      sawToolActivity,
      true,
      'expected tool_use activity over WebSocket',
    );
    assert.ok(
      seenPhases.includes('tool_use'),
      `expected tool_use phase in ${JSON.stringify(seenPhases)}`,
    );
    assert.equal(seenPhases.at(-1), 'completed');

    const finalState = (await (
      await fetch(`${baseUrl}/api/state`)
    ).json()) as BoardState;
    const finalCard = finalState.cards.find((c) => c.id === created.id);
    assert.ok(finalCard?.agentProgress);
    assert.equal(finalCard.agentProgress.phase, 'completed');
    assert.equal(finalCard.agentProgress.eventCount, 3);
    assert.ok(finalCard.agentProgress.finishedAt);
    assert.match(
      finalCard.comments[0]?.text ?? '',
      /🔧 edit_file: src\/App\.tsx/,
    );
  });

  it('pauses on quota error and resumes via POST /api/cards/:id/continue with 404/400/409 guards', async () => {
    const missingRes = await fetch(
      `${baseUrl}/api/cards/card_missing/continue`,
      {
        method: 'POST',
      },
    );
    assert.equal(missingRes.status, 404);

    const quotaScript = path.join(tempDir, 'api-quota-fail.mjs');
    fs.writeFileSync(
      quotaScript,
      [
        `console.error('error: Individual quota reached. Resets in 3h15m.');`,
        `console.error('AGY_ERROR: {"short_error":"RESOURCE_EXHAUSTED (code 429): Individual quota reached. Resets in 3h15m.","status":"RESOURCE_EXHAUSTED","error_code":429}');`,
        `process.exit(3);`,
      ].join('\n'),
      'utf8',
    );
    const continuePromptFile = path.join(
      tempDir,
      'api-credit-continue-prompt.txt',
    );
    const continueScript = path.join(tempDir, 'api-continue-ok.mjs');
    fs.writeFileSync(
      continueScript,
      [
        `import fs from 'node:fs';`,
        `fs.writeFileSync(${JSON.stringify(continuePromptFile)}, process.argv.at(-1) ?? '', 'utf8');`,
        `setTimeout(() => process.exit(0), 250);`,
      ].join('\n'),
      'utf8',
    );

    await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoPath: tempDir,
        agentCommand: `node ${quotaScript}`,
        autoPickDelaySec: 60,
        autoPickupPaused: true,
        requirePlanApproval: false,
      }),
    });

    const createRes = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Quota paused card', column: 'todo' }),
    });
    const created = (await createRes.json()) as { id: string };

    const runRes = await fetch(`${baseUrl}/api/cards/${created.id}/run`, {
      method: 'POST',
    });
    assert.equal(runRes.status, 202);

    const pausedDeadline = Date.now() + 5000;
    let pausedCard: BoardState['cards'][number] | undefined;
    while (Date.now() < pausedDeadline) {
      const s = (await (
        await fetch(`${baseUrl}/api/state`)
      ).json()) as BoardState;
      pausedCard = s.cards.find((c) => c.id === created.id);
      if (pausedCard?.agentStatus === 'out_of_credit') break;
      await new Promise((r) => setTimeout(r, 25));
    }

    assert.equal(pausedCard?.agentStatus, 'out_of_credit');
    assert.equal(pausedCard?.creditError?.resetHint, 'Resets in 3h15m.');
    assert.equal(pausedCard?.column, 'in_progress');

    await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoPath: tempDir,
        agentCommand: `node ${continueScript}`,
        autoPickDelaySec: 60,
        autoPickupPaused: true,
      }),
    });

    const continueRes = await fetch(
      `${baseUrl}/api/cards/${created.id}/continue`,
      {
        method: 'POST',
      },
    );
    assert.equal(continueRes.status, 202);
    const continueBody = (await continueRes.json()) as {
      ok: boolean;
      runMode: string;
      card: BoardState['cards'][number];
    };
    assert.equal(continueBody.ok, true);
    assert.equal(continueBody.runMode, 'continue');
    assert.equal(continueBody.card.agentStatus, 'running');
    assert.equal(continueBody.card.creditError, undefined);

    const dupRes = await fetch(`${baseUrl}/api/cards/${created.id}/continue`, {
      method: 'POST',
    });
    assert.equal(dupRes.status, 409);

    const doneDeadline = Date.now() + 5000;
    let doneCard: BoardState['cards'][number] | undefined;
    while (Date.now() < doneDeadline) {
      const s = (await (
        await fetch(`${baseUrl}/api/state`)
      ).json()) as BoardState;
      doneCard = s.cards.find((c) => c.id === created.id);
      if (doneCard?.column === 'pr_review' && doneCard.agentStatus === 'idle')
        break;
      await new Promise((r) => setTimeout(r, 25));
    }

    assert.equal(doneCard?.column, 'pr_review');
    assert.equal(doneCard?.agentStatus, 'idle');
    assert.equal(doneCard?.creditError, undefined);
    assert.match(
      fs.readFileSync(continuePromptFile, 'utf8'),
      /ran out of credit\/quota/,
    );

    // Cancelled cards reject /continue with 400
    const cancelCreateRes = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Cancelled continue guard',
        column: 'cancelled',
      }),
    });
    const cancelledCard = (await cancelCreateRes.json()) as { id: string };
    const continueCancelledRes = await fetch(
      `${baseUrl}/api/cards/${cancelledCard.id}/continue`,
      { method: 'POST' },
    );
    assert.equal(continueCancelledRes.status, 400);
    const continueCancelledBody = (await continueCancelledRes.json()) as {
      ok: boolean;
      error: string;
    };
    assert.equal(continueCancelledBody.ok, false);
    assert.match(continueCancelledBody.error, /cancelled/i);
  });

  it('validates and triggers continue work from a direct user comment via POST /api/cards/:id/continue', async () => {
    const promptOutFile = path.join(tempDir, 'api-comment-continue-prompt.txt');
    const slowContinueScript = path.join(tempDir, 'slow-continue.mjs');
    fs.writeFileSync(
      slowContinueScript,
      `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(promptOutFile)}, process.argv.at(-1) ?? ''); setTimeout(() => process.exit(0), 350);\n`,
      'utf8',
    );

    await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoPath: tempDir,
        agentCommand: `node ${slowContinueScript}`,
        autoPickDelaySec: 60,
        autoPickupPaused: false,
      }),
    });

    // 404 for unknown card
    const missingCardRes = await fetch(
      `${baseUrl}/api/cards/card_missing/continue`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ commentId: 'cmt_1' }),
      },
    );
    assert.equal(missingCardRes.status, 404);

    // 400 when attempting to continue a cancelled card
    const cancelledRes = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Cancelled continue card',
        column: 'cancelled',
      }),
    });
    const cancelledCard = (await cancelledRes.json()) as { id: string };
    const cancelledCommentRes = await fetch(
      `${baseUrl}/api/cards/${cancelledCard.id}/comments`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'Comment on cancelled card' }),
      },
    );
    const cancelledComment = (await cancelledCommentRes.json()) as {
      id: string;
    };
    const continueCancelledRes = await fetch(
      `${baseUrl}/api/cards/${cancelledCard.id}/continue`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ commentId: cancelledComment.id }),
      },
    );
    assert.equal(continueCancelledRes.status, 400);
    const continueCancelledBody = (await continueCancelledRes.json()) as {
      ok: boolean;
      error: string;
    };
    assert.equal(continueCancelledBody.ok, false);
    assert.match(continueCancelledBody.error, /cancelled/i);

    const createRes = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Continue from comment card',
        column: 'pr_review',
      }),
    });
    assert.equal(createRes.status, 201);
    const card = (await createRes.json()) as { id: string };

    // 400 when commentId is missing on a non-out-of-credit card
    const missingBodyRes = await fetch(
      `${baseUrl}/api/cards/${card.id}/continue`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      },
    );
    assert.equal(missingBodyRes.status, 400);

    // 404 when commentId does not exist on the card
    const missingCommentRes = await fetch(
      `${baseUrl}/api/cards/${card.id}/continue`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ commentId: 'cmt_nonexistent' }),
      },
    );
    assert.equal(missingCommentRes.status, 404);

    // Add a direct user comment
    const commentRes = await fetch(`${baseUrl}/api/cards/${card.id}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: 'Please add unit tests for the new button',
      }),
    });
    assert.equal(commentRes.status, 201);
    const userComment = (await commentRes.json()) as {
      id: string;
      author: string;
      text: string;
    };
    assert.equal(userComment.author, 'user');

    // Trigger continue with the user comment
    const continueRes = await fetch(
      `${baseUrl}/api/cards/${card.id}/continue`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ commentId: userComment.id }),
      },
    );
    assert.equal(continueRes.status, 202);
    const continueBody = (await continueRes.json()) as {
      ok: boolean;
      mode: string;
      commentId: string;
      card: BoardState['cards'][number];
    };
    assert.equal(continueBody.ok, true);
    assert.equal(continueBody.mode, 'continue');
    assert.equal(continueBody.commentId, userComment.id);
    assert.equal(continueBody.card.id, card.id);
    assert.equal(continueBody.card.agentStatus, 'running');
    assert.equal(continueBody.card.agentProgress?.mode, 'continue');

    // Reject duplicate concurrent continue while agent is running
    const duplicateRes = await fetch(
      `${baseUrl}/api/cards/${card.id}/continue`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ commentId: userComment.id }),
      },
    );
    assert.equal(duplicateRes.status, 409);

    // Wait for agent to complete and move back to pr_review
    const deadline = Date.now() + 6000;
    let finalCard: BoardState['cards'][number] | undefined;
    while (Date.now() < deadline) {
      const s = (await (
        await fetch(`${baseUrl}/api/state`)
      ).json()) as BoardState;
      finalCard = s.cards.find((c) => c.id === card.id);
      if (finalCard?.column === 'pr_review' && finalCard.agentStatus === 'idle')
        break;
      await new Promise((r) => setTimeout(r, 25));
    }

    assert.equal(finalCard?.column, 'pr_review');
    assert.equal(finalCard?.agentStatus, 'idle');
    assert.equal(finalCard?.agentProgress?.mode, 'continue');
    assert.ok(
      finalCard?.comments.some((c) =>
        c.text.includes('Continuing work from comment'),
      ),
    );
    assert.match(
      finalCard?.comments.at(-1)?.text ?? '',
      /Continued work from comment \(exit 0\)/,
    );

    const capturedPrompt = fs.readFileSync(promptOutFile, 'utf8');
    assert.match(
      capturedPrompt,
      /User Comment to Continue From:\nPlease add unit tests for the new button/,
    );

    // 400 when attempting to continue from an agent-authored comment
    const agentComment = finalCard?.comments.find((c) => c.author === 'agent');
    assert.ok(agentComment);
    const agentContinueRes = await fetch(
      `${baseUrl}/api/cards/${card.id}/continue`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ commentId: agentComment.id }),
      },
    );
    assert.equal(agentContinueRes.status, 400);
    const agentErr = (await agentContinueRes.json()) as { error: string };
    assert.match(agentErr.error, /user comments/i);

    // After continue finishes, POST /api/cards/:id/resolve-conflict still succeeds
    const resolveRes = await fetch(
      `${baseUrl}/api/cards/${card.id}/resolve-conflict`,
      {
        method: 'POST',
      },
    );
    assert.equal(resolveRes.status, 202);
    const resolveBody = (await resolveRes.json()) as {
      ok: boolean;
      mode: string;
      card: BoardState['cards'][number];
    };
    assert.equal(resolveBody.ok, true);
    assert.equal(resolveBody.mode, 'resolve_conflict');
    assert.equal(resolveBody.card.agentProgress?.mode, 'resolve_conflict');

    const resolveDeadline = Date.now() + 6000;
    let resolvedCard: BoardState['cards'][number] | undefined;
    while (Date.now() < resolveDeadline) {
      const s = (await (
        await fetch(`${baseUrl}/api/state`)
      ).json()) as BoardState;
      resolvedCard = s.cards.find((c) => c.id === card.id);
      if (
        resolvedCard?.column === 'pr_review' &&
        resolvedCard.agentStatus === 'idle'
      )
        break;
      await new Promise((r) => setTimeout(r, 25));
    }
    assert.equal(resolvedCard?.column, 'pr_review');
    assert.equal(resolvedCard?.agentStatus, 'idle');
    assert.equal(resolvedCard?.agentProgress?.mode, 'resolve_conflict');
    assert.match(
      resolvedCard?.comments.at(-1)?.text ?? '',
      /Merge conflicts resolved \(exit 0\)/,
    );
  });
});

describe('Modular repository layout and file sizes', () => {
  it('organizes source code under src/app, src/server, and src/shared with colocated tests', () => {
    const repoRoot = process.cwd();

    assert.equal(fs.existsSync(path.join(repoRoot, 'server')), false);
    assert.equal(fs.existsSync(path.join(repoRoot, 'src/app/main.tsx')), true);
    assert.equal(
      fs.existsSync(path.join(repoRoot, 'src/app/App/App.tsx')),
      true,
    );
    assert.equal(
      fs.existsSync(path.join(repoRoot, 'src/app/App/App.test.ts')),
      true,
    );
    assert.equal(
      fs.existsSync(path.join(repoRoot, 'src/server/server.ts')),
      true,
    );
    assert.equal(
      fs.existsSync(path.join(repoRoot, 'src/server/server.test.ts')),
      true,
    );
    assert.equal(
      fs.existsSync(path.join(repoRoot, 'src/shared/types.ts')),
      true,
    );
    assert.equal(
      fs.existsSync(path.join(repoRoot, 'src/shared/progress/progress.ts')),
      true,
    );
    assert.equal(
      fs.existsSync(
        path.join(repoRoot, 'src/shared/progress/progress.test.ts'),
      ),
      true,
    );

    const srcEntries = fs.readdirSync(path.join(repoRoot, 'src')).sort();
    assert.deepEqual(srcEntries, ['app', 'server', 'shared']);

    const indexHtml = fs.readFileSync(
      path.join(repoRoot, 'index.html'),
      'utf8',
    );
    assert.match(indexHtml, /src="\/src\/app\/main\.tsx"/);

    const pkg = JSON.parse(
      fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'),
    ) as { scripts: Record<string, string> };
    assert.equal(pkg.scripts.server, 'tsx src/server/server.ts');
    assert.equal(pkg.scripts['server:dev'], 'tsx watch src/server/server.ts');
    assert.match(pkg.scripts.test, /src\/\*\*\/\*\.test\.ts/);
  });

  it('keeps production source files modular and under 400 lines to reduce review friction and merge conflicts', () => {
    const srcRoot = path.join(process.cwd(), 'src');
    const sourceFiles = collectFilesRecursive(srcRoot).filter(
      (file) => !file.endsWith('.test.ts') && !file.endsWith('.test.tsx'),
    );

    assert.ok(
      sourceFiles.length >= 25,
      `expected modular split across src/, found ${sourceFiles.length} files`,
    );

    const oversized: string[] = [];
    for (const file of sourceFiles) {
      const lineCount = fs.readFileSync(file, 'utf8').split('\n').length;
      if (lineCount > 400) {
        oversized.push(
          `${path.relative(process.cwd(), file)} (${lineCount} lines)`,
        );
      }
    }

    assert.deepEqual(
      oversized,
      [],
      `expected all production source files under 400 lines, found: ${oversized.join(', ')}`,
    );
  });

  it('wraps every companion file group (.ts, .tsx, .test.ts, .test.tsx, .css.ts, .mjs) in a matching <name>/ directory', () => {
    const srcRoot = path.join(process.cwd(), 'src');
    const companionSuffixes = [
      '.test.tsx',
      '.test.ts',
      '.css.ts',
      '.tsx',
      '.ts',
      '.mjs',
    ];
    const filesByDir = new Map<string, string[]>();

    for (const file of collectFilesRecursive(srcRoot)) {
      const dir = path.dirname(file);
      const list = filesByDir.get(dir) ?? [];
      list.push(path.basename(file));
      filesByDir.set(dir, list);
    }

    const violations: string[] = [];
    for (const [dir, names] of filesByDir) {
      const dirBasename = path.basename(dir);
      const stems = new Map<string, string[]>();

      for (const name of names) {
        const suffix = companionSuffixes.find((ext) => name.endsWith(ext));
        if (!suffix) continue;
        const stem = name.slice(0, -suffix.length);
        const group = stems.get(stem) ?? [];
        group.push(name);
        stems.set(stem, group);
      }

      for (const [stem, group] of stems) {
        if (group.length >= 2 && dirBasename !== stem) {
          const relDir = path.relative(process.cwd(), dir);
          violations.push(
            `${relDir}/{${group.sort().join(', ')}} (expected parent dir "${stem}")`,
          );
        }
      }
    }

    assert.deepEqual(
      violations,
      [],
      `expected companion files to be wrapped in matching <name>/ folders, found: ${violations.join('; ')}`,
    );
  });
});
