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

const getFreePort = (): Promise<number> => {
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
};

const waitForServer = async (baseUrl: string): Promise<void> => {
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
};

const startTestServer = async (options?: {
  initialState?: Record<string, unknown>;
}): Promise<TestServer> => {
  const tempDir = fs.mkdtempSync(
    path.join(os.tmpdir(), 'ideas-board-cancelled-e2e-'),
  );
  const dataFile = path.join(tempDir, 'state.json');
  if (options?.initialState) {
    fs.writeFileSync(
      dataFile,
      JSON.stringify(options.initialState, null, 2),
      'utf8',
    );
  }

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
};

test.describe('Cancelled status column & workflow (Playwright E2E)', () => {
  let srv: TestServer;

  test.beforeEach(async () => {
    srv = await startTestServer();
  });

  test.afterEach(async () => {
    await srv.close();
  });

  test('renders Cancelled column in the single-row Kanban board and supports quick Cancel Card & reopening', async ({
    page,
  }) => {
    await fetch(`${srv.baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoPath: srv.tempDir,
        agentCommand: 'node -e process.exit(0)',
        autoPickDelaySec: 60,
        autoPickupPaused: true,
      }),
    });

    // Seed a conflicting PR Review card so we can verify conflict styling clears on cancel
    const createRes = await fetch(`${srv.baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Drop legacy migration',
        description: 'No longer needed',
        column: 'pr_review',
      }),
    });
    const created = (await createRes.json()) as { id: string };
    await fetch(`${srv.baseUrl}/api/cards/${created.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prUrl: 'https://github.com/acme/ideas-board/pull/201',
        prStatus: {
          number: 201,
          state: 'open',
          mergeable: 'conflicting',
          checkedAt: '2026-12-28T03:00:00.000Z',
        },
      }),
    });

    await page.goto(srv.baseUrl);

    const columns = page.locator('section[data-testid="column"]');
    await expect(columns).toHaveCount(8);

    // All 7 columns should sit on a single horizontal row (same top coordinate)
    const boxes = await columns.evaluateAll((els) =>
      els.map((el) => Math.round(el.getBoundingClientRect().top)),
    );
    expect(new Set(boxes).size).toBe(1);

    const columnByTitle = (title: string) =>
      page.locator('section[data-testid="column"]').filter({
        has: page.locator('[data-testid="column-title"]', { hasText: title }),
      });

    const prReviewCol = columnByTitle('PR Review');
    const cancelledCol = columnByTitle('Cancelled');
    const triageCol = columnByTitle('Triage');

    await expect(cancelledCol).toHaveAttribute('data-cancelled', 'true');

    const conflictCard = prReviewCol.locator('[data-testid="card"]', {
      hasText: 'Drop legacy migration',
    });
    await expect(conflictCard).toHaveAttribute('data-conflict', 'true');
    await expect(
      conflictCard.locator('button[data-testid="card-resolve-btn"]'),
    ).toBeVisible();

    // Open card modal and click quick "Cancel Card" button
    await conflictCard.locator('[data-testid="card-title"]').click();
    const modal = page.locator('[data-testid="modal"]');
    await expect(modal).toBeVisible();
    await expect(
      modal.getByRole('button', { name: 'Resolve Conflict' }),
    ).toBeVisible();
    await expect(
      modal.getByRole('button', { name: 'Check Status' }),
    ).toBeVisible();

    await modal.getByRole('button', { name: 'Cancel Card' }).click();

    // Modal immediately reflects Cancelled status: notice shown, actions disabled/hidden
    await expect(
      modal.locator('select[data-testid="status-select"]'),
    ).toHaveValue('cancelled');
    await expect(
      modal.locator('[data-testid="cancelled-notice"]'),
    ).toContainText('This card is Cancelled and will not move forward.');
    await expect(
      modal.getByRole('button', { name: 'Cancel Card' }),
    ).toHaveCount(0);
    await expect(
      modal.getByRole('button', { name: 'Check Status' }),
    ).toHaveCount(0);
    await expect(
      modal.getByRole('button', { name: 'Resolve Conflict' }),
    ).toHaveCount(0);
    await expect(
      modal.getByRole('button', { name: 'Run Agent Now' }),
    ).toBeDisabled();

    await modal.getByRole('button', { name: 'Close card modal' }).click();

    // Card is now in Cancelled column with cancelled styling and no conflict highlight/button/badge
    const cancelledCard = cancelledCol.locator('[data-testid="card"]', {
      hasText: 'Drop legacy migration',
    });
    await expect(cancelledCard).toBeVisible();
    await expect(cancelledCard).toHaveAttribute('data-cancelled', 'true');
    await expect(cancelledCard).not.toHaveAttribute('data-conflict', 'true');
    await expect(
      cancelledCard.locator(
        '[data-testid="card-pr-status"][data-tone="conflict"]',
      ),
    ).toHaveCount(0);
    await expect(
      cancelledCard.locator('button[data-testid="card-resolve-btn"]'),
    ).toHaveCount(0);

    // Reopen card by changing status column back to Triage
    await cancelledCard.locator('[data-testid="card-title"]').click();
    await expect(modal).toBeVisible();
    await modal
      .locator('select[data-testid="status-select"]')
      .selectOption('triage');

    await expect(modal.locator('[data-testid="cancelled-notice"]')).toHaveCount(
      0,
    );
    await expect(
      modal.getByRole('button', { name: 'Cancel Card' }),
    ).toBeVisible();
    await expect(
      modal.getByRole('button', { name: 'Run Agent Now' }),
    ).toBeEnabled();

    await modal.getByRole('button', { name: 'Close card modal' }).click();
    await expect(
      triageCol.locator('[data-testid="card"]', {
        hasText: 'Drop legacy migration',
      }),
    ).toBeVisible();
  });

  test('stops a running agent when cancelled from the modal and supports creating cards directly in Cancelled', async ({
    page,
  }) => {
    const longAgent = path.join(srv.tempDir, 'long-agent.mjs');
    fs.writeFileSync(longAgent, 'setInterval(() => {}, 1000);\n', 'utf8');

    await fetch(`${srv.baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoPath: srv.tempDir,
        agentCommand: `node ${longAgent}`,
        autoPickDelaySec: 60,
        autoPickupPaused: true,
        requirePlanApproval: false,
      }),
    });

    await fetch(`${srv.baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Cancel mid-run task',
        column: 'todo',
      }),
    });

    await page.goto(srv.baseUrl);

    const columnByTitle = (title: string) =>
      page.locator('section[data-testid="column"]').filter({
        has: page.locator('[data-testid="column-title"]', { hasText: title }),
      });

    const todoCol = columnByTitle('TODO');
    const inProgressCol = columnByTitle('In Progress');
    const cancelledCol = columnByTitle('Cancelled');

    // Start the agent via modal
    await todoCol
      .locator('[data-testid="card"]', { hasText: 'Cancel mid-run task' })
      .click();
    const modal = page.locator('[data-testid="modal"]');
    await modal.getByRole('button', { name: 'Run Agent Now' }).click();
    await expect(
      modal.getByRole('button', { name: 'Kill Agent' }),
    ).toBeVisible();
    await expect(
      inProgressCol.locator('[data-testid="card"]', {
        hasText: 'Cancel mid-run task',
      }),
    ).toBeVisible();

    // Cancel the card while the agent is actively running
    await modal.getByRole('button', { name: 'Cancel Card' }).click();

    await expect(
      modal.locator('select[data-testid="status-select"]'),
    ).toHaveValue('cancelled');
    await expect(modal.locator('[data-testid="comments-list"]')).toContainText(
      'Agent stopped because card was moved to Cancelled.',
    );
    await expect(modal.getByRole('button', { name: 'Kill Agent' })).toHaveCount(
      0,
    );
    await modal.getByRole('button', { name: 'Close card modal' }).click();

    await expect(
      cancelledCol.locator('[data-testid="card"]', {
        hasText: 'Cancel mid-run task',
      }),
    ).toBeVisible();

    // Create a new card directly in Cancelled via New Card modal
    await page.getByRole('button', { name: 'New Card' }).click();
    const newCardModal = page.locator('[data-testid="modal"]');
    await newCardModal.getByLabel('Title').fill('Parked idea');
    await newCardModal.getByLabel('Initial Column').selectOption('cancelled');
    await newCardModal.getByRole('button', { name: 'Create Card' }).click();

    const parkedCard = cancelledCol.locator('[data-testid="card"]', {
      hasText: 'Parked idea',
    });
    await expect(parkedCard).toBeVisible();
    await expect(parkedCard).toHaveAttribute('data-cancelled', 'true');
  });
});
