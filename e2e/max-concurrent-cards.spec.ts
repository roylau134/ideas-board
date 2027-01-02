import fs from 'node:fs';
import path from 'node:path';

import { expect, test } from '@playwright/test';

import { startIsolatedE2eServer, type IsolatedE2eServer } from './helpers.js';

test.describe('Max Concurrent Running Cards setting & UI queue (Playwright E2E)', () => {
  let srv: IsolatedE2eServer;

  test.beforeEach(async () => {
    srv = await startIsolatedE2eServer({
      prefix: 'ideas-board-concurrency-e2e-',
      initGitRepo: false,
      mockGh: false,
    });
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
