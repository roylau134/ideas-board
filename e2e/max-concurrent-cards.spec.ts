import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

import { expect, test } from '@playwright/test';

interface TestServer {
  baseUrl: string;
  tempDir: string;
  close: () => Promise<void>;
}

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
  const deadline = Date.now() + 8_000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/state`);
      if (res.ok) return;
    } catch {
      // retry until server is listening
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Ideas Board server did not become ready at ${baseUrl}`);
}

async function startTestServer(): Promise<TestServer> {
  const tempDir = fs.mkdtempSync(
    path.join(os.tmpdir(), 'ideas-board-concurrency-e2e-'),
  );
  const dataFile = path.join(tempDir, 'state.json');
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const tsxBin = path.join(process.cwd(), 'node_modules', '.bin', 'tsx');

  const child: ChildProcess = spawn(tsxBin, ['src/server/server.ts'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(port),
      IDEAS_BOARD_DATA_FILE: dataFile,
      IDEAS_BOARD_SYNC_INTERVAL_MS: '0',
    },
    stdio: 'pipe',
  });

  try {
    await waitForServer(baseUrl);
  } catch (err) {
    if (!child.killed) child.kill('SIGTERM');
    fs.rmSync(tempDir, { recursive: true, force: true });
    throw err;
  }

  return {
    baseUrl,
    tempDir,
    async close() {
      if (!child.killed) {
        child.kill('SIGTERM');
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          try {
            child.kill('SIGKILL');
          } catch {
            // ignore
          }
          resolve();
        }, 2000);
        child.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
      });
      fs.rmSync(tempDir, { recursive: true, force: true });
    },
  };
}

test.describe('Max Concurrent Running Cards setting & UI queue (Playwright E2E)', () => {
  let srv: TestServer;

  test.beforeEach(async () => {
    srv = await startTestServer();
  });

  test.afterEach(async () => {
    await srv.close();
  });

  test('defaults to 2 max, updates via Settings modal, queues extra cards, and drains when raised', async ({
    page,
  }) => {
    const workerScript = path.join(srv.tempDir, 'e2e-worker.cjs');
    fs.writeFileSync(
      workerScript,
      `
const fs = require('node:fs');
const path = require('node:path');
const prompt = process.argv[2] || '';
const match = prompt.match(/Task Title:\\s*(.+)/);
const name = (match ? match[1] : 'unknown').trim();
const releaseFile = path.join(__dirname, name + '.release');
const deadline = Date.now() + 12000;
const timer = setInterval(() => {
  if (fs.existsSync(releaseFile) || Date.now() > deadline) {
    clearInterval(timer);
    process.exit(0);
  }
}, 20);
`,
      'utf8',
    );

    await fetch(`${srv.baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoPath: srv.tempDir,
        agentCommand: `node ${workerScript}`,
        autoPickDelaySec: 60,
        autoPickupPaused: true,
        requirePlanApproval: false,
      }),
    });

    await fetch(`${srv.baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'e2e-card-1', column: 'todo' }),
    });
    await fetch(`${srv.baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'e2e-card-2', column: 'todo' }),
    });

    await page.goto(srv.baseUrl);

    const columnByTitle = (title: string) =>
      page.locator('section[data-testid="column"]').filter({
        has: page.locator('[data-testid="column-title"]', { hasText: title }),
      });

    const todoCol = columnByTitle('TODO');
    const inProgressCol = columnByTitle('In Progress');
    const prReviewCol = columnByTitle('PR Review');

    // Default limit is 2 -> In Progress header shows "0/2 max"
    await expect(
      inProgressCol.locator('[data-testid="column-count"]'),
    ).toHaveText('0/2 max');

    // Open Settings modal, verify default value is 2, lower it to 1 and save
    await page.getByRole('button', { name: 'Settings' }).click();
    const settingsModal = page.locator('[data-testid="modal"]');
    await settingsModal.getByRole('tab', { name: 'Workflow & Board' }).click();
    const maxInput = settingsModal.getByLabel('Max Concurrent Running Cards');
    await expect(maxInput).toHaveValue('2');
    await maxInput.fill('1');
    await settingsModal.getByRole('button', { name: 'Save Settings' }).click();
    await expect(settingsModal).toHaveCount(0);

    await expect(
      inProgressCol.locator('[data-testid="column-count"]'),
    ).toHaveText('0/1 max');

    // Start card 1 -> runs immediately, In Progress shows 1/1 max
    await todoCol
      .locator('[data-testid="card"]', { hasText: 'e2e-card-1' })
      .click();
    const cardModal = page.locator('[data-testid="modal"]');
    await cardModal.getByRole('button', { name: 'Run Agent Now' }).click();
    await expect(
      cardModal.getByRole('button', { name: 'Kill Agent' }),
    ).toBeVisible();
    await cardModal.getByRole('button', { name: 'Close card modal' }).click();

    await expect(
      inProgressCol.locator('[data-testid="column-count"]'),
    ).toHaveText('1/1 max');
    await expect(
      inProgressCol.locator('[data-testid="card"]', { hasText: 'e2e-card-1' }),
    ).toBeVisible();

    // Start card 2 while card 1 is running -> card 2 stays queued in TODO
    await todoCol
      .locator('[data-testid="card"]', { hasText: 'e2e-card-2' })
      .click();
    await cardModal.getByRole('button', { name: 'Run Agent Now' }).click();
    await expect(
      cardModal.getByRole('button', { name: 'Cancel Queue' }),
    ).toBeVisible();
    await cardModal.getByRole('button', { name: 'Close card modal' }).click();

    const queuedCard2 = todoCol.locator('[data-testid="card"]', {
      hasText: 'e2e-card-2',
    });
    await expect(queuedCard2).toBeVisible();
    await expect(
      queuedCard2.locator(
        '[data-testid="card-status-pill"][data-variant="queued"]',
      ),
    ).toHaveText('Queued');
    await expect(
      inProgressCol.locator('[data-testid="column-count"]'),
    ).toHaveText('1/1 max');

    // Raise Max Concurrent Running Cards from 1 to 2 -> card 2 drains and starts immediately
    await page.getByRole('button', { name: 'Settings' }).click();
    await settingsModal.getByRole('tab', { name: 'Workflow & Board' }).click();
    await settingsModal.getByLabel('Max Concurrent Running Cards').fill('2');
    await settingsModal.getByRole('button', { name: 'Save Settings' }).click();

    await expect(
      inProgressCol.locator('[data-testid="column-count"]'),
    ).toHaveText('2/2 max');
    await expect(
      inProgressCol.locator('[data-testid="card"]', { hasText: 'e2e-card-2' }),
    ).toBeVisible();

    // Release both workers -> both finish cleanly in PR Review and count returns to 0/2 max
    fs.writeFileSync(
      path.join(srv.tempDir, 'e2e-card-1.release'),
      'ok',
      'utf8',
    );
    fs.writeFileSync(
      path.join(srv.tempDir, 'e2e-card-2.release'),
      'ok',
      'utf8',
    );

    await expect(
      prReviewCol.locator('[data-testid="card"]', { hasText: 'e2e-card-1' }),
    ).toBeVisible();
    await expect(
      prReviewCol.locator('[data-testid="card"]', { hasText: 'e2e-card-2' }),
    ).toBeVisible();
    await expect(
      inProgressCol.locator('[data-testid="column-count"]'),
    ).toHaveText('0/2 max');
  });
});
