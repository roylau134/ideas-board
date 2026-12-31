import type { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import {
  getFreePort,
  startTestServer,
  stopChildGracefully,
} from '../src/server/test-helpers';

test.describe('Braid Design System UI integration (Playwright E2E)', () => {
  let serverProc: ChildProcess | undefined;
  let baseUrl = '';
  let tempDir = '';

  test.beforeEach(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-board-braid-e2e-'));
    const dataFile = path.join(tempDir, 'state.json');
    const now = new Date().toISOString();

    fs.writeFileSync(
      dataFile,
      JSON.stringify(
        {
          config: {
            repoPath: tempDir,
            repoPrompt: 'Use Braid Design System',
            agentCommand: 'node -e "process.exit(0)"',
            autoPickDelaySec: 60,
            autoPickupPaused: true,
            maxConcurrentCards: 2,
          },
          cards: [
            {
              id: 'braid-card-1',
              title: 'Migrate header & banners to Braid',
              description:
                'Use BraidProvider with seekJobs theme, Heading, Badge, Button, and Alert.',
              column: 'in_progress',
              comments: [
                {
                  id: 'c-1',
                  author: 'user',
                  text: 'Looks clean with Braid seekJobs theme!',
                  createdAt: now,
                },
              ],
              agentStatus: 'idle',
              createdAt: now,
              updatedAt: now,
            },
            {
              id: 'braid-card-2',
              title: 'Review PR with Braid badges',
              description: 'Ensure PR badges and modal forms render cleanly.',
              column: 'pr_review',
              prUrl: 'https://github.com/acme/ideas-board/pull/42',
              prStatus: {
                state: 'open',
                mergeable: 'MERGEABLE',
                checkedAt: now,
              },
              comments: [],
              agentStatus: 'idle',
              createdAt: now,
              updatedAt: now,
            },
          ],
        },
        null,
        2,
      ),
    );

    const port = await getFreePort();
    baseUrl = `http://127.0.0.1:${port}`;
    serverProc = await startTestServer({ port, dataFile });
  });

  test.afterEach(async () => {
    await stopChildGracefully(serverProc);
    serverProc = undefined;
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  test('renders BraidProvider theme, header, caution alert banner, board cards, and Braid modals', async ({
    page,
  }) => {
    const screenshotDir = process.env.BRAID_SCREENSHOT_DIR;
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(baseUrl);

    // Header renders with Braid Heading, Live Badge, and Braid Buttons
    await expect(page.getByRole('heading', { name: 'Ideas Board', level: 1 })).toBeVisible();
    await expect(page.locator('.badge', { hasText: 'Live' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'New Card' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Repo Settings' })).toBeVisible();

    // Paused auto-pickup renders inside Braid Alert banner
    const pausedBanner = page
      .getByRole('status')
      .filter({ hasText: 'LLM auto-pickup paused:' });
    await expect(pausedBanner).toBeVisible();
    await expect(pausedBanner.getByRole('button', { name: 'Resume Pickup' })).toBeVisible();

    // Board columns and cards render with Braid seekJobs light theme background
    const bodyBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(bodyBg).toBe('rgb(255, 255, 255)');
    await expect(
      page.locator('.card', { hasText: 'Migrate header & banners to Braid' }),
    ).toBeVisible();

    if (screenshotDir) {
      await page.screenshot({ path: path.join(screenshotDir, 'board-overview.png') });
    }

    // Open New Card modal and verify Braid form controls (TextField, Textarea, Dropdown)
    await page.getByRole('button', { name: 'New Card' }).click();
    const newCardModal = page.locator('.modal');
    await expect(newCardModal).toBeVisible();
    await expect(newCardModal.getByLabel('Title')).toBeVisible();
    await expect(newCardModal.getByLabel('Description')).toBeVisible();
    await expect(newCardModal.getByLabel('Initial Column')).toBeVisible();
    if (screenshotDir) {
      await page.screenshot({ path: path.join(screenshotDir, 'new-card-modal.png') });
    }
    await newCardModal.getByRole('button', { name: 'Cancel' }).click();
    await expect(newCardModal).toHaveCount(0);

    // Open Repo Settings modal and verify Braid TextFields & Checkboxes
    await page.getByRole('button', { name: 'Repo Settings' }).click();
    const settingsModal = page.locator('.modal');
    await expect(settingsModal).toBeVisible();
    await expect(settingsModal.getByLabel('Local Cloned Repo Path')).toBeVisible();
    await expect(settingsModal.getByLabel('Max Concurrent Running Cards')).toBeVisible();
    await expect(settingsModal.getByLabel(/Pause automatic LLM pickup/i)).toBeChecked();
    if (screenshotDir) {
      await page.screenshot({ path: path.join(screenshotDir, 'settings-modal.png') });
    }
    await settingsModal.getByRole('button', { name: 'Cancel' }).click();
    await expect(settingsModal).toHaveCount(0);
  });
});
