import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { expect, test } from '@playwright/test';

import { startIsolatedE2eServer } from './helpers.js';

interface TestServer {
  baseUrl: string;
  tempDir: string;
  fixtureFile: string;
  close: () => Promise<void>;
}

const startTestServer = async (options?: {
  syncIntervalMs?: number;
  initialCards?: Array<Record<string, unknown>>;
  initialPrs?: Array<Record<string, unknown>>;
}): Promise<TestServer> => {
  const mockDir = fs.mkdtempSync(
    path.join(os.tmpdir(), 'ideas-board-refresh-mock-'),
  );
  const fixtureFile = path.join(mockDir, 'gh-prs.json');
  const mockBinDir = path.join(mockDir, 'bin');
  fs.mkdirSync(mockBinDir, { recursive: true });
  const mockGhPath = path.join(mockBinDir, 'gh');
  fs.writeFileSync(
    mockGhPath,
    [
      '#!/usr/bin/env node',
      `const fs = require('node:fs');`,
      `const prs = JSON.parse(fs.readFileSync(process.env.MOCK_GH_FIXTURE, 'utf8'));`,
      `const args = process.argv.slice(2);`,
      `if (args[0] === 'pr' && args[1] === 'list') {`,
      `  process.stdout.write(JSON.stringify(prs));`,
      `  process.exit(0);`,
      `}`,
      `if (args[0] === 'pr' && args[1] === 'view') {`,
      `  const num = Number(args[2]);`,
      `  const found = prs.find((p) => p.number === num);`,
      `  if (!found) { process.stderr.write('not found'); process.exit(1); }`,
      `  process.stdout.write(JSON.stringify(found));`,
      `  process.exit(0);`,
      `}`,
      `process.stderr.write('unsupported gh command: ' + args.join(' '));`,
      `process.exit(1);`,
    ].join('\n'),
    { mode: 0o755 },
  );

  fs.writeFileSync(
    fixtureFile,
    JSON.stringify(options?.initialPrs ?? []),
    'utf8',
  );

  try {
    const server = await startIsolatedE2eServer({
      prefix: 'ideas-board-refresh-e2e-',
      initGitRepo: false,
      mockGh: false,
      syncIntervalMs: options?.syncIntervalMs,
      initialState: {
        config: {
          repoPath: '',
          repoPrompt: '',
          agentCommand: 'node -e process.exit(0)',
          autoPickDelaySec: 60,
          autoPickupPaused: true,
        },
        cards: options?.initialCards ?? [],
      },
      extraEnv: {
        MOCK_GH_FIXTURE: fixtureFile,
        PATH: mockBinDir,
      },
    });
    return {
      baseUrl: server.baseUrl,
      tempDir: server.tempDir,
      fixtureFile,
      async close() {
        await server.close();
        fs.rmSync(mockDir, { recursive: true, force: true });
      },
    };
  } catch (err) {
    fs.rmSync(mockDir, { recursive: true, force: true });
    throw err;
  }
};

test.describe('Compact RHS auto-update & merged Refresh control (Playwright E2E)', () => {
  let srv: TestServer;

  test.afterEach(async () => {
    await srv?.close();
  });

  test('places a compact merged 30s auto-update control in header RHS with no duplicate Refresh button', async ({
    page,
  }) => {
    srv = await startTestServer();
    await page.goto(srv.baseUrl, { waitUntil: 'networkidle' });

    const headerLeft = page.locator('[data-testid="header-left"]');
    const headerActions = page.locator('[data-testid="header-actions"]');

    // Control is moved out of LHS and placed inside RHS (.header-actions)
    await expect(
      headerLeft.locator('[data-testid="refresh-pill"]'),
    ).toHaveCount(0);
    const control = headerActions.locator('[data-testid="refresh-pill"]');
    await expect(control).toBeVisible();

    // No separate standalone "Refresh" button exists in header actions
    await expect(
      headerActions.locator('button', { hasText: /^Refresh$/ }),
    ).toHaveCount(0);

    // Control defaults to 30s active countdown and compact geometry on the RHS
    const triggerBtn = control.locator(
      'button[data-testid="refresh-trigger-btn"]',
    );
    const toggleBtn = control.locator(
      'button[data-testid="refresh-toggle-btn"]',
    );
    await expect(triggerBtn).toBeVisible();
    await expect(toggleBtn).toBeVisible();

    await expect(control).toHaveAttribute('data-phase', 'active');
    await expect(control.locator('[data-testid="refresh-label"]')).toHaveText(
      /^\d+s$/,
    );
    const labelText =
      (
        await control.locator('[data-testid="refresh-label"]').textContent()
      )?.trim() ?? '';
    const seconds = Number.parseInt(labelText, 10);
    expect(seconds).toBeGreaterThan(5);
    expect(seconds).toBeLessThanOrEqual(30);

    const tooltip = (await triggerBtn.getAttribute('title')) ?? '';
    expect(tooltip).toContain('Click to refresh board & sync merged PRs now');
    expect(tooltip).toContain('Board auto-refresh: Active (every 30s)');

    // Verify visual placement on the right side and compact size
    const leftBox = await headerLeft.boundingBox();
    const controlBox = await control.boundingBox();
    expect(leftBox).not.toBeNull();
    expect(controlBox).not.toBeNull();
    expect(controlBox!.x).toBeGreaterThanOrEqual(leftBox!.x + leftBox!.width);
    expect(controlBox!.width).toBeLessThanOrEqual(130);
    expect(controlBox!.height).toBeLessThanOrEqual(42);
  });

  test('triggers manual refresh & PR sync on click and supports pause/resume toggle', async ({
    page,
  }) => {
    srv = await startTestServer({
      syncIntervalMs: 0,
      initialCards: [
        {
          id: 'card_rhs_sync',
          title: 'Merged PR via RHS refresh',
          description:
            'Moves to Done when merged RHS refresh control is clicked',
          column: 'pr_review',
          prUrl: 'https://github.com/acme/ideas-board/pull/301',
          agentStatus: 'idle',
          comments: [],
          createdAt: '2026-12-28T02:00:00.000Z',
          updatedAt: '2026-12-28T02:00:00.000Z',
        },
      ],
      initialPrs: [
        {
          number: 301,
          state: 'OPEN',
          isDraft: false,
          url: 'https://github.com/acme/ideas-board/pull/301',
          headRefName: 'feat/rhs-sync',
          mergeable: 'MERGEABLE',
          mergeStateStatus: 'CLEAN',
          reviewDecision: '',
          mergedAt: null,
        },
      ],
    });

    await page.goto(srv.baseUrl, { waitUntil: 'networkidle' });

    const control = page.locator(
      '[data-testid="header-actions"] [data-testid="refresh-pill"]',
    );
    const triggerBtn = control.locator(
      'button[data-testid="refresh-trigger-btn"]',
    );
    const toggleBtn = control.locator(
      'button[data-testid="refresh-toggle-btn"]',
    );

    const columnByTitle = (title: string) =>
      page.locator('section[data-testid="column"]').filter({
        has: page.locator('[data-testid="column-title"]', { hasText: title }),
      });

    await expect(
      columnByTitle('PR Review').locator('[data-testid="card-title"]', {
        hasText: 'Merged PR via RHS refresh',
      }),
    ).toBeVisible();

    // Pause auto-refresh via integrated toggle button
    await expect(toggleBtn).toHaveAttribute('aria-pressed', 'false');
    await toggleBtn.click();
    await expect(control).toHaveAttribute('data-phase', 'paused');
    await expect(control.locator('[data-testid="refresh-label"]')).toHaveText(
      'Paused',
    );
    await expect(toggleBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(toggleBtn).toHaveAttribute(
      'aria-label',
      'Resume auto-refresh',
    );

    // Mark PR #301 merged on GitHub, then click the main refresh button even while paused
    fs.writeFileSync(
      srv.fixtureFile,
      JSON.stringify([
        {
          number: 301,
          state: 'MERGED',
          isDraft: false,
          url: 'https://github.com/acme/ideas-board/pull/301',
          headRefName: 'feat/rhs-sync',
          mergeable: 'UNKNOWN',
          reviewDecision: '',
          mergedAt: '2026-12-28T04:00:00Z',
        },
      ]),
      'utf8',
    );

    await triggerBtn.click();

    await expect(
      columnByTitle('Done').locator('[data-testid="card-title"]', {
        hasText: 'Merged PR via RHS refresh',
      }),
    ).toBeVisible({ timeout: 5000 });
    await expect(
      page.locator('[data-testid="sync-banner-success"]'),
    ).toContainText('Auto-synced: moved 1 merged PR to Done.');

    // Resume auto-refresh -> settles back to active 30s countdown after initial refresh pulse
    await toggleBtn.click();
    await expect(toggleBtn).toHaveAttribute('aria-pressed', 'false');
    await expect(toggleBtn).toHaveAttribute('aria-label', 'Pause auto-refresh');
    await expect(control).toHaveAttribute('data-phase', 'active');
    await expect(control.locator('[data-testid="refresh-label"]')).toHaveText(
      /^\d+s$/,
    );
    const resumedLabel =
      (
        await control.locator('[data-testid="refresh-label"]').textContent()
      )?.trim() ?? '';
    expect(Number.parseInt(resumedLabel, 10)).toBeGreaterThan(5);
    expect(Number.parseInt(resumedLabel, 10)).toBeLessThanOrEqual(30);
  });
});
