import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import WebSocket from 'ws';

import type { BoardState, LocalModelsState } from '../../shared/types.js';
import {
  getFreePort,
  stopChildGracefully,
  waitForServer,
} from '../test-helpers.js';

describe('GET /api/models, POST /api/models/scan, and agentModel execution', () => {
  let tempDir: string;
  let mockBinDir: string;
  let invocationLogFile: string;
  let port: number;
  let baseUrl: string;
  let child: ChildProcess;

  before(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-board-models-api-'));
    mockBinDir = path.join(tempDir, 'bin');
    fs.mkdirSync(mockBinDir, { recursive: true });
    invocationLogFile = path.join(tempDir, 'agy-invocations.json');

    const mockAgyPath = path.join(mockBinDir, 'agy');
    fs.writeFileSync(
      mockAgyPath,
      [
        '#!/usr/bin/env node',
        `const fs = require('node:fs');`,
        `const args = process.argv.slice(2);`,
        `if (args[0] === 'models') {`,
        `  process.stderr.write('Fetching available models...\\n');`,
        `  process.stdout.write([`,
        `    'gemini-4-neon-high\\tGemini Neon (High)',`,
        `    'claude-sonnet-5-5-high\\tClaude Sonnet 5.5 (High)',`,
        `  ].join('\\n') + '\\n');`,
        `  process.exit(0);`,
        `}`,
        `fs.writeFileSync(`,
        `  process.env.MOCK_AGY_LOG_FILE,`,
        `  JSON.stringify({ args, modelEnv: process.env.IDEAS_BOARD_AGENT_MODEL || '' }),`,
        `  'utf8',`,
        `);`,
        `console.log(JSON.stringify({ type: 'result', status: 'success', result: 'Done' }));`,
        `process.exit(0);`,
      ].join('\n'),
      { mode: 0o755 },
    );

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
        MOCK_AGY_LOG_FILE: invocationLogFile,
        PATH: `${mockBinDir}${path.delimiter}${process.env.PATH ?? ''}`,
      },
      stdio: 'pipe',
    });

    await waitForServer(baseUrl);
  });

  after(async () => {
    await stopChildGracefully(child);
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('scans local models, broadcasts via WS, persists selection, and passes --model when running an agent', async () => {
    const initialModelsRes = await fetch(`${baseUrl}/api/models`);
    assert.equal(initialModelsRes.status, 200);
    const initialModels = (await initialModelsRes.json()) as LocalModelsState;
    assert.deepEqual(initialModels, { models: [], scannedAt: null });

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });

    const scannedBroadcast = new Promise<BoardState>((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error('Timed out waiting for WS model scan')),
        5000,
      );
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString()) as {
          type: string;
          data: BoardState;
        };
        if (
          msg.type === 'state' &&
          (msg.data.localModels?.models.length ?? 0) === 2
        ) {
          clearTimeout(timeout);
          resolve(msg.data);
        }
      });
    });

    const scanRes = await fetch(`${baseUrl}/api/models/scan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(scanRes.status, 200);
    const scanPayload = (await scanRes.json()) as {
      ok: boolean;
      localModels: LocalModelsState;
      state: BoardState;
    };
    assert.equal(scanPayload.ok, true);
    assert.equal(scanPayload.localModels.source, 'agy');
    assert.equal(scanPayload.localModels.command, 'agy models');
    assert.deepEqual(scanPayload.localModels.models, [
      { id: 'gemini-4-neon-high', label: 'Gemini Neon (High)', source: 'agy' },
      {
        id: 'claude-sonnet-5-5-high',
        label: 'Claude Sonnet 5.5 (High)',
        source: 'agy',
      },
    ]);

    const wsState = await scannedBroadcast;
    ws.close();
    assert.equal(wsState.localModels?.models.length, 2);

    // Cached GET /api/models returns the scanned models
    const cachedRes = await fetch(`${baseUrl}/api/models`);
    const cached = (await cachedRes.json()) as LocalModelsState;
    assert.equal(cached.models.length, 2);

    // Configure repoPath, agy -p, and selected agentModel
    const cfgRes = await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoPath: tempDir,
        agentCommand: 'agy --dangerously-skip-permissions -p',
        agentModel: 'claude-sonnet-5-5-high',
        autoPickDelaySec: 60,
        autoPickupPaused: true,
        requirePlanApproval: false,
      }),
    });
    assert.equal(cfgRes.status, 200);
    const savedConfig = (await cfgRes.json()) as BoardState['config'];
    assert.equal(savedConfig.agentModel, 'claude-sonnet-5-5-high');

    // Run a card and verify agy receives --model claude-sonnet-5-5-high
    const createRes = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Test model flag card', column: 'todo' }),
    });
    const created = (await createRes.json()) as { id: string };

    const runRes = await fetch(`${baseUrl}/api/cards/${created.id}/run`, {
      method: 'POST',
    });
    assert.equal(runRes.status, 202);

    const deadline = Date.now() + 5000;
    let finalCard: BoardState['cards'][number] | undefined;
    while (Date.now() < deadline) {
      const state = (await (
        await fetch(`${baseUrl}/api/state`)
      ).json()) as BoardState;
      finalCard = state.cards.find((c) => c.id === created.id);
      if (finalCard?.column === 'pr_review' && finalCard.agentStatus === 'idle')
        break;
      await new Promise((r) => setTimeout(r, 40));
    }

    assert.equal(finalCard?.column, 'pr_review');
    assert.match(
      finalCard?.comments[0]?.text ?? '',
      /model: `claude-sonnet-5-5-high`/,
    );

    const logged = JSON.parse(fs.readFileSync(invocationLogFile, 'utf8')) as {
      args: string[];
      modelEnv: string;
    };
    assert.equal(logged.modelEnv, 'claude-sonnet-5-5-high');
    const modelIdx = logged.args.indexOf('--model');
    assert.ok(
      modelIdx >= 0,
      `expected --model in args: ${JSON.stringify(logged.args)}`,
    );
    assert.equal(logged.args[modelIdx + 1], 'claude-sonnet-5-5-high');
    const printIdx = logged.args.indexOf('-p');
    assert.ok(
      printIdx > modelIdx,
      'expected --model before -p so -p consumes prompt',
    );

    // Scanning an invalid command reports a clear error cleanly
    const errScanRes = await fetch(`${baseUrl}/api/models/scan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agentCommand: '/no/such/path/agy -p' }),
    });
    assert.equal(errScanRes.status, 200);
    const errPayload = (await errScanRes.json()) as {
      localModels: LocalModelsState;
    };
    assert.deepEqual(errPayload.localModels.models, []);
    assert.match(
      errPayload.localModels.error ?? '',
      /not found on this machine/i,
    );
  });
});
