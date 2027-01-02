import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import WebSocket from 'ws';

import type { BoardState } from '../shared/types.js';

import {
  getFreePort,
  startTestServer,
  stopChildGracefully,
  waitForServer,
} from './test-helpers.js';

describe('Server hot reload & restart agent catch-back integration', () => {
  it('catches back a running agent across server restart, streams live output, rejects duplicate runs, and finishes to pr_review', async () => {
    const tempDir = fs.mkdtempSync(
      path.join(os.tmpdir(), 'ideas-board-reload-test-'),
    );
    const dataFile = path.join(tempDir, 'state.json');
    const port = await getFreePort();
    const baseUrl = `http://127.0.0.1:${port}`;

    let srv1: ChildProcess | undefined;
    let srv2: ChildProcess | undefined;

    try {
      srv1 = await startTestServer({ port, dataFile });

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
          requirePlanApproval: false,
        }),
      });

      const createRes = await fetch(`${baseUrl}/api/cards`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Hot reload survivor card',
          column: 'todo',
        }),
      });
      assert.equal(createRes.status, 201);
      const created = (await createRes.json()) as { id: string };

      const runRes = await fetch(`${baseUrl}/api/cards/${created.id}/run`, {
        method: 'POST',
      });
      assert.equal(runRes.status, 202);

      const preDeadline = Date.now() + 5000;
      while (Date.now() < preDeadline) {
        const s = (await (
          await fetch(`${baseUrl}/api/state`)
        ).json()) as BoardState;
        const c = s.cards.find((item) => item.id === created.id);
        if (
          c?.agentStatus === 'running' &&
          c.agentProgress?.currentActivity.includes('agent.ts')
        ) {
          break;
        }
        await new Promise((r) => setTimeout(r, 30));
      }

      const exitCode = await stopChildGracefully(srv1);
      srv1 = undefined;
      assert.equal(exitCode, 0);

      srv2 = await startTestServer({ port, dataFile });

      const afterRestartState = (await (
        await fetch(`${baseUrl}/api/state`)
      ).json()) as BoardState;
      const reattached = afterRestartState.cards.find(
        (c) => c.id === created.id,
      );
      assert.equal(reattached?.column, 'in_progress');
      assert.equal(reattached?.agentStatus, 'running');
      assert.ok(
        reattached?.agentProgress?.reattachedAt,
        'expected reattachedAt timestamp',
      );

      const dupRes = await fetch(`${baseUrl}/api/cards/${created.id}/run`, {
        method: 'POST',
      });
      assert.equal(dupRes.status, 409);

      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      await new Promise<void>((resolve, reject) => {
        ws.once('open', () => resolve());
        ws.once('error', reject);
      });

      let sawPostReloadTool = false;
      const done = new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(
          () =>
            reject(
              new Error('Timed out waiting for reattached agent completion'),
            ),
          6000,
        );
        ws.on('message', (raw) => {
          const msg = JSON.parse(raw.toString()) as {
            type: string;
            data: BoardState;
          };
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

      assert.equal(
        sawPostReloadTool,
        true,
        'expected live post-reload tool update over WebSocket',
      );

      const finalState = (await (
        await fetch(`${baseUrl}/api/state`)
      ).json()) as BoardState;
      const finalCard = finalState.cards.find((c) => c.id === created.id);
      assert.equal(finalCard?.column, 'pr_review');
      assert.equal(finalCard?.agentStatus, 'idle');
      assert.equal(
        finalCard?.prUrl,
        'https://github.com/acme/ideas-board/pull/555',
      );
      assert.match(
        finalCard?.comments[0]?.text ?? '',
        /read_file: src\/server\/agent\.ts/,
      );
      assert.match(finalCard?.comments[0]?.text ?? '', /run_command: npm test/);
    } finally {
      await stopChildGracefully(srv1);
      await stopChildGracefully(srv2);
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('catches back a running agent during a real tsx watch hot reload and supports stopping it', async () => {
    const tempDir = fs.mkdtempSync(
      path.join(os.tmpdir(), 'ideas-board-tsx-watch-test-'),
    );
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

    const watchProc = spawn(
      tsxBin,
      ['watch', '--clear-screen=false', wrapperEntry],
      {
        cwd: process.cwd(),
        env: {
          ...process.env,
          PORT: String(port),
          IDEAS_BOARD_DATA_FILE: dataFile,
          IDEAS_BOARD_SYNC_INTERVAL_MS: '0',
        },
        stdio: 'pipe',
      },
    );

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
          agentCommand:
            "node -e console.log('WATCH_AGENT_ALIVE');setInterval(()=>{},1000)",
          autoPickDelaySec: 60,
          autoPickupPaused: true,
          requirePlanApproval: false,
        }),
      });

      const createRes = await fetch(`${baseUrl}/api/cards`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'tsx watch reload card',
          column: 'todo',
        }),
      });
      const created = (await createRes.json()) as { id: string };

      const runRes = await fetch(`${baseUrl}/api/cards/${created.id}/run`, {
        method: 'POST',
      });
      assert.equal(runRes.status, 202);

      const readyDeadline = Date.now() + 5000;
      while (Date.now() < readyDeadline) {
        const s = (await (
          await fetch(`${baseUrl}/api/state`)
        ).json()) as BoardState;
        const c = s.cards.find((item) => item.id === created.id);
        if (c?.comments.some((cmt) => cmt.text.includes('WATCH_AGENT_ALIVE')))
          break;
        await new Promise((r) => setTimeout(r, 30));
      }

      fs.writeFileSync(
        triggerFile,
        'export const reloadVersion = 2;\n',
        'utf8',
      );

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

      const stopRes = await fetch(`${baseUrl}/api/cards/${created.id}/stop`, {
        method: 'POST',
      });
      assert.equal(stopRes.status, 200);
      assert.deepEqual(await stopRes.json(), { ok: true, stopped: true });

      const stopDeadline = Date.now() + 5000;
      let stoppedCard: BoardState['cards'][number] | undefined;
      while (Date.now() < stopDeadline) {
        const s = (await (
          await fetch(`${baseUrl}/api/state`)
        ).json()) as BoardState;
        stoppedCard = s.cards.find((item) => item.id === created.id);
        if (stoppedCard?.agentStatus === 'idle') break;
        await new Promise((r) => setTimeout(r, 40));
      }

      assert.equal(stoppedCard?.agentStatus, 'idle');
      assert.equal(stoppedCard?.agentProgress?.phase, 'stopped');
      assert.match(
        stoppedCard?.comments.at(-1)?.text ?? '',
        /Agent stopped by user/,
      );
    } finally {
      await stopChildGracefully(watchProc);
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
