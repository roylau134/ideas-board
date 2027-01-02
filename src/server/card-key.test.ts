import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';

import { buildPrompt } from './agent/prompt.js';
import {
  getFreePort,
  startTestServer,
  stopChildGracefully,
} from './test-helpers.js';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-board-card-key-'));
const dataFile = path.join(tempDir, 'state.json');

// Seed legacy cards without `key` to verify automatic migration on Store.load()
fs.writeFileSync(
  dataFile,
  JSON.stringify(
    {
      config: {
        repoPath: '',
        repoPrompt: '',
        agentCommand: 'agy',
        autoPickDelaySec: 5,
        autoPickupPaused: true,
        maxConcurrentCards: 2,
        requirePlanApproval: false,
      },
      cards: [
        {
          id: 'card_newer',
          title: 'Newer legacy card',
          description: '',
          column: 'triage',
          agentStatus: 'idle',
          comments: [],
          createdAt: '2026-01-02T00:00:00.000Z',
          updatedAt: '2026-01-02T00:00:00.000Z',
        },
        {
          id: 'card_older',
          title: 'Older legacy card',
          description: '',
          column: 'triage',
          agentStatus: 'idle',
          comments: [],
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    },
    null,
    2,
  ),
  'utf8',
);

const port = await getFreePort();
const baseUrl = `http://127.0.0.1:${port}`;
const serverProc = await startTestServer({ port, dataFile, syncIntervalMs: 0 });

after(async () => {
  await stopChildGracefully(serverProc);
  fs.rmSync(tempDir, { recursive: true, force: true });
});

const requestJson = async <T>(
  pathname: string,
  init?: RequestInit,
): Promise<{ status: number; body: T }> => {
  const res = await fetch(`${baseUrl}${pathname}`, init);
  const body = (await res.json()) as T;
  return { status: res.status, body };
};

describe('JIRA-style Card IDs (store + HTTP API + prompt)', () => {
  it('migrates legacy cards without keys in chronological order', async () => {
    const older = await requestJson<{ id: string; key: string }>(
      '/api/cards/IDEA-1',
    );
    const newer = await requestJson<{ id: string; key: string }>(
      '/api/cards/idea-2',
    );
    assert.equal(older.status, 200);
    assert.equal(older.body.id, 'card_older');
    assert.equal(older.body.key, 'IDEA-1');
    assert.equal(newer.status, 200);
    assert.equal(newer.body.id, 'card_newer');
    assert.equal(newer.body.key, 'IDEA-2');
  });

  it('assigns sequential keys on POST /api/cards and supports GET/PATCH/DELETE by key', async () => {
    const created = await requestJson<{
      id: string;
      key: string;
      title: string;
    }>('/api/cards', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'First new card' }),
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.key, 'IDEA-3');

    // GET by case-insensitive key
    const fetched = await requestJson<{
      id: string;
      key: string;
      title: string;
    }>('/api/cards/idea-3');
    assert.equal(fetched.status, 200);
    assert.equal(fetched.body.id, created.body.id);
    assert.equal(fetched.body.key, 'IDEA-3');

    // PATCH by key
    const patched = await requestJson<{
      id: string;
      key: string;
      title: string;
    }>('/api/cards/IDEA-3', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Renamed via key' }),
    });
    assert.equal(patched.status, 200);
    assert.equal(patched.body.title, 'Renamed via key');

    // Unknown key returns 404
    const missing = await requestJson<{ error: string }>('/api/cards/IDEA-999');
    assert.equal(missing.status, 404);

    // DELETE by key
    const deleted = await requestJson<{ ok: boolean }>('/api/cards/IDEA-3', {
      method: 'DELETE',
    });
    assert.equal(deleted.status, 200);
    assert.equal(deleted.body.ok, true);
  });

  it('uses custom cardKeyPrefix from config for newly created cards without renumbering', async () => {
    const updatedCfg = await requestJson<{ cardKeyPrefix: string }>(
      '/api/config',
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cardKeyPrefix: 'proj' }),
      },
    );
    assert.equal(updatedCfg.status, 200);
    assert.equal(updatedCfg.body.cardKeyPrefix, 'PROJ');

    const created = await requestJson<{ id: string; key: string }>(
      '/api/cards',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Custom prefix card' }),
      },
    );
    assert.equal(created.status, 201);
    assert.equal(created.body.key, 'PROJ-4');
  });

  it('includes Task ID in agent prompt when card has a key', () => {
    const prompt = buildPrompt(
      {
        id: 'card_4',
        key: 'PROJ-4',
        title: 'Custom prefix card',
        description: '',
        column: 'todo',
        agentStatus: 'idle',
        comments: [],
        createdAt: '2026-01-03T00:00:00.000Z',
        updatedAt: '2026-01-03T00:00:00.000Z',
      },
      '',
    );
    assert.match(prompt, /Task ID: PROJ-4/);
    assert.match(prompt, /Task Title: Custom prefix card/);
  });
});
