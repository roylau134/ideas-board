import assert from 'node:assert/strict';
import type { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import WebSocket from 'ws';

import type { BoardState, SyncStatus } from '../../shared/types.js';
import {
  getFreePort,
  startTestServer,
  stopChildGracefully,
  waitForCondition,
} from '../test-helpers.js';

describe('HTTP API: PR sync, comments PR_URL capture, and auto-pickup pause/resume', () => {
  let tempDir: string;
  let port: number;
  let baseUrl: string;
  let child: ChildProcess;

  before(async () => {
    tempDir = fs.mkdtempSync(
      path.join(os.tmpdir(), 'ideas-board-sync-api-test-'),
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

  it('responds to POST /api/sync with sync summary, syncStatus, and WebSocket sync events', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });

    const syncEvents: SyncStatus[] = [];
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString()) as {
        type: string;
        data: SyncStatus;
      };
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
      body: JSON.stringify({
        title: 'Stuck PR Review card',
        column: 'pr_review',
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as { id: string };

    const beforeStatus = (await (
      await fetch(`${baseUrl}/api/sync/status`)
    ).json()) as SyncStatus;
    assert.ok(beforeStatus.untrackedPrReviewCards >= 1);

    const patchRes = await fetch(`${baseUrl}/api/cards/${created.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prUrl: 'https://github.com/acme/ideas/pull/77/files',
      }),
    });
    assert.equal(patchRes.status, 200);
    const patched = (await patchRes.json()) as { prUrl?: string };
    assert.equal(patched.prUrl, 'https://github.com/acme/ideas/pull/77');

    const afterStatus = (await (
      await fetch(`${baseUrl}/api/sync/status`)
    ).json()) as SyncStatus;
    assert.equal(
      afterStatus.untrackedPrReviewCards,
      beforeStatus.untrackedPrReviewCards - 1,
    );
    assert.ok(afterStatus.trackedPrCards >= 1);

    const stateRes = await fetch(`${baseUrl}/api/state`);
    const state = (await stateRes.json()) as BoardState;
    assert.equal(state.syncStatus?.trackedPrCards, afterStatus.trackedPrCards);
    assert.equal(
      state.syncStatus?.untrackedPrReviewCards,
      afterStatus.untrackedPrReviewCards,
    );

    await fetch(`${baseUrl}/api/cards/${created.id}`, { method: 'DELETE' });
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
        requirePlanApproval: false,
      }),
    });

    const badRes = await fetch(`${baseUrl}/api/pickup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paused: 'yes' }),
    });
    assert.equal(badRes.status, 400);

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });

    const pausedBroadcast = new Promise<BoardState>((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error('Timed out waiting for pause broadcast')),
        3000,
      );
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString()) as {
          type: string;
          data: BoardState;
        };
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

    const todoCreateRes = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Wait in TODO while paused',
        column: 'todo',
      }),
    });
    assert.equal(todoCreateRes.status, 201);
    const todoCard = (await todoCreateRes.json()) as {
      id: string;
      agentStatus: string;
    };
    assert.equal(todoCard.agentStatus, 'idle');

    const manualCreateRes = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Manual fix while paused',
        column: 'pr_review',
      }),
    });
    const manualCard = (await manualCreateRes.json()) as { id: string };
    const manualRunRes = await fetch(
      `${baseUrl}/api/cards/${manualCard.id}/run`,
      {
        method: 'POST',
      },
    );
    assert.equal(manualRunRes.status, 202);

    await waitForCondition(
      async () => {
        const res = await fetch(`${baseUrl}/api/state`);
        const state = (await res.json()) as BoardState;
        const card = state.cards.find((c) => c.id === manualCard.id);
        return (
          card?.agentStatus === 'idle' && (card.comments?.length ?? 0) >= 2
        );
      },
      {
        timeoutMs: 5000,
        intervalMs: 40,
        description: 'manual card run to finish while auto-pickup is paused',
      },
    );
    const midState = (await (
      await fetch(`${baseUrl}/api/state`)
    ).json()) as BoardState;
    const stillTodo = midState.cards.find((c) => c.id === todoCard.id);
    assert.equal(stillTodo?.column, 'todo');
    assert.equal(stillTodo?.agentStatus, 'idle');
    const finishedManual = midState.cards.find((c) => c.id === manualCard.id);
    assert.equal(finishedManual?.column, 'pr_review');
    assert.equal(finishedManual?.agentStatus, 'idle');
    assert.ok((finishedManual?.comments.length ?? 0) >= 2);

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
      const s = (await (
        await fetch(`${baseUrl}/api/state`)
      ).json()) as BoardState;
      resumedCard = s.cards.find((c) => c.id === todoCard.id);
      if (resumedCard?.column === 'pr_review') break;
      await new Promise((r) => setTimeout(r, 40));
    }
    assert.equal(resumedCard?.column, 'pr_review');
    assert.equal(resumedCard?.agentStatus, 'idle');

    const cfgPauseRes = await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ autoPickupPaused: true }),
    });
    assert.equal(cfgPauseRes.status, 200);
    assert.equal(
      ((await cfgPauseRes.json()) as { autoPickupPaused: boolean })
        .autoPickupPaused,
      true,
    );

    const cfgResumeRes = await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ autoPickupPaused: false }),
    });
    assert.equal(cfgResumeRes.status, 200);
    assert.equal(
      ((await cfgResumeRes.json()) as { autoPickupPaused: boolean })
        .autoPickupPaused,
      false,
    );
  });

  it('captures explicit PR_URL from comments and exposes POST /api/cards/:id/sync', async () => {
    const missingSyncRes = await fetch(
      `${baseUrl}/api/cards/missing-card/sync`,
      { method: 'POST' },
    );
    assert.equal(missingSyncRes.status, 404);

    const createRes = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'PR comment capture card',
        column: 'pr_review',
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as { id: string };

    const commentRes = await fetch(
      `${baseUrl}/api/cards/${created.id}/comments`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: 'Linked manually\nPR_URL: https://github.com/acme/repo/pull/91/files',
        }),
      },
    );
    assert.equal(commentRes.status, 201);

    const stateAfterComment = (await (
      await fetch(`${baseUrl}/api/state`)
    ).json()) as BoardState;
    const cardAfterComment = stateAfterComment.cards.find(
      (c) => c.id === created.id,
    );
    assert.equal(
      cardAfterComment?.prUrl,
      'https://github.com/acme/repo/pull/91',
    );

    const noPrRes = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'No PR card', column: 'pr_review' }),
    });
    assert.equal(noPrRes.status, 201);
    const noPrCard = (await noPrRes.json()) as { id: string };

    const syncCardRes = await fetch(
      `${baseUrl}/api/cards/${noPrCard.id}/sync`,
      { method: 'POST' },
    );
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
