import { expect, test } from '@playwright/test';
import type { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  getFreePort,
  startTestServer,
  stopChildGracefully,
  waitForServer,
} from '../src/server/test-helpers.js';

test.describe('Plan Review workflow (Playwright E2E)', () => {
  let tempDir = '';
  let baseUrl = '';
  let child: ChildProcess | undefined;

  test.beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-board-e2e-plan-'));
    const dataFile = path.join(tempDir, 'state.json');
    const stubCliPath = path.join(tempDir, 'stub-agent.mjs');

    fs.writeFileSync(
      stubCliPath,
      `const args = process.argv.slice(2);
const prompt = args[args.length - 1] ?? '';
if (prompt.includes('do NOT modify any files')) {
  console.log('PLAN_START');
  console.log('1. Inspect codebase\\n2. Implement feature safely\\n3. Run full test suite');
  console.log('PLAN_END');
} else {
  console.log('Implementing approved plan...');
  console.log('PR_URL: https://github.com/acme/demo/pull/99');
}
`,
      'utf8',
    );

    const port = await getFreePort();
    baseUrl = `http://127.0.0.1:${port}`;
    child = await startTestServer({ port, dataFile });
    await waitForServer(baseUrl);

    await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoPath: tempDir,
        agentCommand: `${process.execPath} ${stubCliPath}`,
        autoPickupPaused: true,
        requirePlanApproval: false,
      }),
    });
  });

  test.afterAll(async () => {
    if (child) {
      await stopChildGracefully(child);
    }
    if (tempDir) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  test('enables plan approval in Settings, drafts plan into Plan Review, and implements upon approval', async ({
    page,
  }) => {
    await page.goto(baseUrl);

    // Enable Require plan approval in Settings
    await page.getByRole('button', { name: /Settings/i }).click();
    const planCheckbox = page.getByLabel(/Require plan approval before implementation/i);
    await expect(planCheckbox).not.toBeChecked();
    await planCheckbox.check();
    await page.getByRole('button', { name: /Save Settings/i }).click();

    // Create a new card in TODO
    await page.getByRole('button', { name: /New Card/i }).click();
    await page.getByPlaceholder(/Add dark mode toggle/i).fill('Plan-first feature');
    await page.getByPlaceholder(/Details, acceptance criteria/i).fill('Verify plan review before coding');
    await page.locator('.modal select.select').selectOption('todo');
    await page.getByRole('button', { name: /Create Card/i }).click();

    // Open card and click Run Agent Now -> should draft plan and move to Plan Review
    await page.locator('.card', { hasText: 'Plan-first feature' }).click();
    await page.getByRole('button', { name: /Run Agent Now/i }).click();

    // Wait for Plan Review section with Awaiting Approval badge and plan content
    await expect(page.locator('.plan-status-badge')).toHaveText('Awaiting Approval', {
      timeout: 10_000,
    });
    await expect(page.locator('.plan-content')).toContainText('Implement feature safely');

    // Close modal and verify card is in Plan Review column with Plan ready badge
    await page.getByRole('button', { name: 'Close card modal' }).click();
    const planReviewCol = page.locator('section.column', {
      has: page.locator('.column-title', { hasText: 'Plan Review' }),
    });
    await expect(planReviewCol.locator('.card', { hasText: 'Plan-first feature' })).toBeVisible();
    await expect(
      planReviewCol.locator('.card', { hasText: 'Plan-first feature' }).locator('.status-pill'),
    ).toHaveText('Plan ready');

    // Re-open card and click Approve & Implement
    await planReviewCol.locator('.card', { hasText: 'Plan-first feature' }).click();
    await page.getByRole('button', { name: /Approve & Implement/i }).click();

    // Plan becomes Approved and card moves to PR Review with PR #99
    await expect(page.locator('.plan-status-badge')).toHaveText('Approved', { timeout: 10_000 });
    await page.getByRole('button', { name: 'Close card modal' }).click();

    const prReviewCol = page.locator('section.column', {
      has: page.locator('.column-title', { hasText: 'PR Review' }),
    });
    await expect(prReviewCol.locator('.card', { hasText: 'Plan-first feature' })).toBeVisible({
      timeout: 10_000,
    });
    await expect(
      prReviewCol.locator('.card', { hasText: 'Plan-first feature' }),
    ).toContainText('PR #99');
  });
});
