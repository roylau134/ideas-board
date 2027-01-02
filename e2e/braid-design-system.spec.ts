import type { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { expect, test } from '@playwright/test';

import {
  getFreePort,
  startTestServer,
  stopChildGracefully,
} from '../src/server/test-helpers.js';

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
            {
              id: 'braid-card-3',
              title: 'Resolve conflict with Braid critical tone',
              description:
                'Conflict card should use light Braid critical tokens.',
              column: 'pr_review',
              prUrl: 'https://github.com/acme/ideas-board/pull/43',
              prStatus: {
                state: 'open',
                mergeable: 'conflicting',
                checkedAt: now,
              },
              comments: [],
              agentStatus: 'idle',
              createdAt: now,
              updatedAt: now,
            },
            {
              id: 'braid-card-4',
              title: 'Cancelled card with Braid neutral tone',
              description:
                'Cancelled card should remain readable on light theme.',
              column: 'cancelled',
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
    await expect(
      page.getByRole('heading', { name: 'Ideas Board', level: 1 }),
    ).toBeVisible();
    await expect(
      page.locator('[data-testid="connection-badge"]', { hasText: 'Live' }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'New Card' })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Repo Settings' }),
    ).toBeVisible();

    // Paused auto-pickup renders inside Braid Alert banner and stays compact
    const pausedBanner = page
      .getByRole('status')
      .filter({ hasText: 'LLM auto-pickup paused:' });
    await expect(pausedBanner).toBeVisible();
    await expect(
      pausedBanner.getByRole('button', { name: 'Resume Pickup' }),
    ).toBeVisible();
    const pausedBannerBox = await pausedBanner.boundingBox();
    expect(pausedBannerBox).not.toBeNull();
    expect(pausedBannerBox!.height).toBeLessThanOrEqual(48);

    // Board columns and cards render with Braid seekJobs light theme background
    const bodyBg = await page.evaluate(
      () => getComputedStyle(document.body).backgroundColor,
    );
    expect(bodyBg).toBe('rgb(255, 255, 255)');

    const normalCard = page.locator('[data-testid="card"]', {
      hasText: 'Migrate header & banners to Braid',
    });
    await expect(normalCard).toBeVisible();
    const normalCardBg = await normalCard.evaluate(
      (el) => getComputedStyle(el).backgroundColor,
    );
    expect(normalCardBg).toBe('rgb(255, 255, 255)');

    // Conflict and cancelled cards use light Braid tones (no dark-slate leftovers)
    const conflictCard = page.locator(
      '[data-testid="card"][data-conflict="true"]',
      {
        hasText: 'Resolve conflict with Braid critical tone',
      },
    );
    await expect(conflictCard).toBeVisible();
    const conflictBg = await conflictCard.evaluate(
      (el) => getComputedStyle(el).backgroundColor,
    );
    expect(conflictBg).not.toBe('rgb(255, 255, 255)');
    expect(conflictBg).not.toContain('30, 41, 59');

    const cancelledCard = page.locator(
      '[data-testid="card"][data-cancelled="true"]',
      {
        hasText: 'Cancelled card with Braid neutral tone',
      },
    );
    await expect(cancelledCard).toBeVisible();
    const cancelledBg = await cancelledCard.evaluate(
      (el) => getComputedStyle(el).backgroundColor,
    );
    expect(cancelledBg).not.toContain('30, 41, 59');

    // Card key badge uses high-contrast Braid foreground color (not legacy #cbd5e1)
    const keyBadge = normalCard.locator('[data-testid="card-key-badge"]');
    await expect(keyBadge).toBeVisible();
    const keyBadgeColor = await keyBadge.evaluate(
      (el) => getComputedStyle(el).color,
    );
    expect(keyBadgeColor).not.toBe('rgb(203, 213, 225)');

    if (screenshotDir) {
      await page.screenshot({
        path: path.join(screenshotDir, 'board-overview.png'),
      });
    }

    // Open New Card modal and verify Braid form controls (TextField, Textarea, Dropdown)
    await page.getByRole('button', { name: 'New Card' }).click();
    const newCardModal = page.locator('[data-testid="modal"]');
    await expect(newCardModal).toBeVisible();
    const modalBg = await newCardModal.evaluate(
      (el) => getComputedStyle(el).backgroundColor,
    );
    expect(modalBg).toBe('rgb(255, 255, 255)');
    await expect(newCardModal.getByLabel('Title')).toBeVisible();
    await expect(newCardModal.getByLabel('Description')).toBeVisible();
    await expect(newCardModal.getByLabel('Initial Column')).toBeVisible();
    if (screenshotDir) {
      await page.screenshot({
        path: path.join(screenshotDir, 'new-card-modal.png'),
      });
    }
    await newCardModal.getByRole('button', { name: 'Cancel' }).click();
    await expect(newCardModal).toHaveCount(0);

    // Open Repo Settings modal and verify Braid Tabs, TextFields & Checkboxes
    await page.getByRole('button', { name: 'Repo Settings' }).click();
    const settingsModal = page.locator('[data-testid="modal"]');
    await expect(settingsModal).toBeVisible();
    await expect(
      settingsModal.getByRole('tab', { name: /Repositories/i }),
    ).toHaveAttribute('aria-selected', 'true');
    await expect(
      settingsModal.getByLabel('Local Cloned Repo Path'),
    ).toBeVisible();
    await settingsModal.getByRole('tab', { name: 'Workflow & Board' }).click();
    await expect(
      settingsModal.getByLabel('Max Concurrent Running Cards'),
    ).toBeVisible();
    await expect(
      settingsModal.getByLabel(/Pause automatic LLM pickup/i),
    ).toBeChecked();
    if (screenshotDir) {
      await page.screenshot({
        path: path.join(screenshotDir, 'settings-modal.png'),
      });
    }
    await settingsModal.getByRole('button', { name: 'Cancel' }).click();
    await expect(settingsModal).toHaveCount(0);
  });

  test('maintains uniform header, column header, and modal footer heights without button wrapping', async ({
    page,
  }) => {
    const screenshotDir = process.env.BRAID_SCREENSHOT_DIR;
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(baseUrl);

    await expect(
      page.getByRole('heading', { name: 'Ideas Board', level: 1 }),
    ).toBeVisible();

    // 1. Header controls should share a uniform height (±2px) and stay single-line
    const headerActions = page.locator('[data-testid="header-actions"]');
    const headerControls = [
      page.locator('[data-testid="repo-pill"]'),
      page.locator('[data-testid="model-selector"]'),
      headerActions.getByRole('button', { name: 'Resume Pickup' }),
      page.locator('[data-testid="refresh-pill"]'),
      headerActions.getByRole('button', { name: 'Repo Settings' }),
      headerActions.getByRole('button', { name: 'New Card' }),
    ];

    const headerHeights = await Promise.all(
      headerControls.map(async (control) => {
        await expect(control).toBeVisible();
        const box = await control.boundingBox();
        expect(box).not.toBeNull();
        return box!.height;
      }),
    );
    const minHeaderHeight = Math.min(...headerHeights);
    const maxHeaderHeight = Math.max(...headerHeights);
    expect(maxHeaderHeight - minHeaderHeight).toBeLessThanOrEqual(2);

    // Repo pill leading icon should not be squished by long paths
    const repoPillSvgBox = await page
      .locator('[data-testid="repo-pill"] svg')
      .first()
      .boundingBox();
    expect(repoPillSvgBox).not.toBeNull();
    expect(repoPillSvgBox!.width).toBeGreaterThanOrEqual(14);

    // 2. All column headers should share a uniform height (±2px) with non-overlapping title & meta
    const columnHeaders = page.locator('[data-testid="column-header"]');
    const columnCount = await columnHeaders.count();
    expect(columnCount).toBeGreaterThanOrEqual(5);

    const colHeaderHeights = await Promise.all(
      Array.from({ length: columnCount }, async (_, i) => {
        const header = columnHeaders.nth(i);
        const box = await header.boundingBox();
        expect(box).not.toBeNull();

        const title = header.locator('[data-testid="column-title"]');
        const meta = header.locator('[data-testid="column-header-meta"]');
        const titleBox = await title.boundingBox();
        const metaBox = await meta.boundingBox();
        expect(titleBox).not.toBeNull();
        expect(metaBox).not.toBeNull();
        // Single-line title height and non-zero gap between title and meta
        expect(titleBox!.height).toBeLessThanOrEqual(28);
        expect(
          metaBox!.x - (titleBox!.x + titleBox!.width),
        ).toBeGreaterThanOrEqual(6);
        return box!.height;
      }),
    );
    expect(
      Math.max(...colHeaderHeights) - Math.min(...colHeaderHeights),
    ).toBeLessThanOrEqual(2);

    // Column header pill buttons should stay single-line (height <= 26px)
    await Promise.all(
      [
        '[data-testid="column-pickup-btn"]',
        '[data-testid="column-plan-btn"]',
        '[data-testid="column-sync-btn"]',
      ].map(async (selector) => {
        const btn = page.locator(selector).first();
        await expect(btn).toBeVisible();
        const box = await btn.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.height).toBeLessThanOrEqual(26);
      }),
    );

    // 3. CardModal footer buttons should share a uniform height (±2px) and stay single-line
    await page
      .locator('[data-testid="card"]', {
        hasText: 'Resolve conflict with Braid critical tone',
      })
      .click();
    const cardModal = page.locator('[data-testid="modal"]');
    await expect(cardModal).toBeVisible();

    const modalFooter = cardModal.locator('[data-testid="modal-footer"]');
    const footerButtons = [
      modalFooter.getByRole('button', { name: 'Delete' }),
      modalFooter.getByRole('button', { name: 'Resolve Conflict' }),
      modalFooter.getByRole('button', { name: 'Run Agent Now' }),
    ];

    const footerMetrics = await Promise.all(
      footerButtons.map(async (btn) => {
        await expect(btn).toBeVisible();
        const box = await btn.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.height).toBeLessThanOrEqual(42);
        return { height: box!.height, top: box!.y };
      }),
    );
    const footerHeights = footerMetrics.map((m) => m.height);
    const footerTops = footerMetrics.map((m) => m.top);
    expect(
      Math.max(...footerHeights) - Math.min(...footerHeights),
    ).toBeLessThanOrEqual(2);
    // All footer buttons should sit on the same row (Delete must not stretch to 100% width)
    expect(
      Math.max(...footerTops) - Math.min(...footerTops),
    ).toBeLessThanOrEqual(2);

    if (screenshotDir) {
      await page.screenshot({
        path: path.join(screenshotDir, 'card-modal.png'),
      });
    }
  });
});
