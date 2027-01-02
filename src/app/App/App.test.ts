import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import type { Page } from '@playwright/test';

interface MinimalBrowser {
  newPage(): Promise<Page>;
  close(): Promise<void>;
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
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/state`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('Server failed to start in time');
}

function findChromeExecutable(): string | undefined {
  const candidates = [
    process.env.PLAYWRIGHT_CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter((p): p is string => Boolean(p));

  return candidates.find((p) => fs.existsSync(p));
}

async function tryLaunchBrowser(): Promise<{
  browser: MinimalBrowser | null;
  skipReason?: string;
}> {
  let pw: {
    chromium: {
      launch(options?: {
        headless?: boolean;
        executablePath?: string;
      }): Promise<MinimalBrowser>;
    };
  };
  try {
    const moduleName = 'playwright';
    pw = (await import(moduleName)) as typeof pw;
  } catch {
    return { browser: null, skipReason: 'playwright package not installed' };
  }

  try {
    const browser = await pw.chromium.launch({ headless: true });
    return { browser };
  } catch {
    const executablePath = findChromeExecutable();
    if (!executablePath) {
      return {
        browser: null,
        skipReason: 'no Chromium or Chrome binary available',
      };
    }
    try {
      const browser = await pw.chromium.launch({
        headless: true,
        executablePath,
      });
      return { browser };
    } catch (err) {
      return {
        browser: null,
        skipReason: `failed to launch browser: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }
}

describe('Playwright UI E2E: PR Review auto-update & auto-move', () => {
  let tempDir: string;
  let fixtureFile: string;
  let port: number;
  let baseUrl: string;
  let serverChild: ChildProcess | undefined;
  let browser: MinimalBrowser | null = null;
  let skipReason: string | undefined;

  before(async () => {
    const distIndex = path.join(process.cwd(), 'dist', 'index.html');
    if (!fs.existsSync(distIndex)) {
      skipReason = 'dist/index.html not built (run pnpm run build first)';
      return;
    }

    const launched = await tryLaunchBrowser();
    browser = launched.browser;
    skipReason = launched.skipReason;
    if (!browser) return;

    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-board-ui-test-'));
    fixtureFile = path.join(tempDir, 'gh-prs.json');

    const mockBinDir = path.join(tempDir, 'bin');
    fs.mkdirSync(mockBinDir, { recursive: true });
    const mockGhPath = path.join(mockBinDir, 'gh');
    fs.writeFileSync(
      mockGhPath,
      [
        '#!/usr/bin/env node',
        `const fs = require('node:fs');`,
        `const fixture = process.env.MOCK_GH_FIXTURE;`,
        `const prs = JSON.parse(fs.readFileSync(fixture, 'utf8'));`,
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
      JSON.stringify([
        {
          number: 101,
          state: 'MERGED',
          isDraft: false,
          url: 'https://github.com/acme/ideas-board/pull/101',
          headRefName: 'feat/merged-pr',
          mergeable: 'UNKNOWN',
          reviewDecision: '',
          mergedAt: '2026-12-28T03:00:00Z',
        },
        {
          number: 102,
          state: 'CLOSED',
          isDraft: false,
          url: 'https://github.com/acme/ideas-board/pull/102',
          headRefName: 'feat/closed-pr',
          mergeable: 'UNKNOWN',
          reviewDecision: '',
          mergedAt: null,
        },
        {
          number: 103,
          state: 'OPEN',
          isDraft: false,
          url: 'https://github.com/acme/ideas-board/pull/103',
          headRefName: 'feat/conflict-pr',
          mergeable: 'CONFLICTING',
          mergeStateStatus: 'DIRTY',
          reviewDecision: '',
          mergedAt: null,
        },
        {
          number: 104,
          state: 'OPEN',
          isDraft: false,
          url: 'https://github.com/acme/ideas-board/pull/104',
          headRefName: 'feat/clean-open-pr',
          mergeable: 'MERGEABLE',
          mergeStateStatus: 'CLEAN',
          reviewDecision: '',
          mergedAt: null,
        },
        {
          number: 105,
          state: 'OPEN',
          isDraft: false,
          url: 'https://github.com/acme/ideas-board/pull/105',
          headRefName: 'feat/card-button-conflict',
          mergeable: 'UNKNOWN',
          mergeStateStatus: 'DIRTY',
          reviewDecision: '',
          mergedAt: null,
        },
      ]),
      'utf8',
    );

    const dataFile = path.join(tempDir, 'state.json');
    fs.writeFileSync(
      dataFile,
      JSON.stringify({
        config: {
          repoPath: '',
          repoPrompt: '',
          agentCommand: 'node -e process.exit(0)',
          autoPickDelaySec: 60,
          autoPickupPaused: true,
        },
        cards: [
          {
            id: 'card_merged_ui',
            title: 'Merged PR card',
            description: 'Should auto-move from PR Review to Done',
            column: 'pr_review',
            prUrl: 'https://github.com/acme/ideas-board/pull/101',
            agentStatus: 'idle',
            comments: [],
            createdAt: '2026-12-28T02:00:00.000Z',
            updatedAt: '2026-12-28T02:00:00.000Z',
          },
          {
            id: 'card_closed_ui',
            title: 'Closed PR card',
            description: 'Should auto-move from PR Review to Triage',
            column: 'pr_review',
            prUrl: 'https://github.com/acme/ideas-board/pull/102',
            agentStatus: 'idle',
            comments: [],
            createdAt: '2026-12-28T02:00:00.000Z',
            updatedAt: '2026-12-28T02:00:00.000Z',
          },
          {
            id: 'card_conflict_ui',
            title: 'Conflicting PR card',
            description:
              'Should stay in PR Review with Conflicts badge, then move on Check Status',
            column: 'pr_review',
            prUrl: 'https://github.com/acme/ideas-board/pull/103',
            agentStatus: 'idle',
            comments: [],
            createdAt: '2026-12-28T02:00:00.000Z',
            updatedAt: '2026-12-28T02:00:00.000Z',
          },
          {
            id: 'card_missing_pr_ui',
            title: 'Untracked PR Review card',
            description: 'Missing a PR link',
            column: 'pr_review',
            agentStatus: 'idle',
            comments: [],
            createdAt: '2026-12-28T02:00:00.000Z',
            updatedAt: '2026-12-28T02:00:00.000Z',
          },
          {
            id: 'card_clean_open_ui',
            title: 'Clean Open PR card',
            description: 'No merge conflicts',
            column: 'pr_review',
            prUrl: 'https://github.com/acme/ideas-board/pull/104',
            agentStatus: 'idle',
            comments: [],
            createdAt: '2026-12-28T02:00:00.000Z',
            updatedAt: '2026-12-28T02:00:00.000Z',
          },
          {
            id: 'card_quick_resolve_ui',
            title: 'Quick Resolve Conflict card',
            description:
              'Trigger resolve conflict from the compact button on the card',
            column: 'pr_review',
            prUrl: 'https://github.com/acme/ideas-board/pull/105',
            agentStatus: 'idle',
            comments: [],
            createdAt: '2026-12-28T02:00:00.000Z',
            updatedAt: '2026-12-28T02:00:00.000Z',
          },
        ],
      }),
      'utf8',
    );

    port = await getFreePort();
    baseUrl = `http://127.0.0.1:${port}`;
    const tsxBin = path.join(process.cwd(), 'node_modules', '.bin', 'tsx');
    serverChild = spawn(tsxBin, ['src/server/server.ts'], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        PORT: String(port),
        IDEAS_BOARD_DATA_FILE: dataFile,
        IDEAS_BOARD_SYNC_INTERVAL_MS: '0',
        MOCK_GH_FIXTURE: fixtureFile,
        PATH: `${mockBinDir}${path.delimiter}${process.env.PATH ?? ''}`,
      },
      stdio: 'pipe',
    });

    await waitForServer(baseUrl);
  });

  after(async () => {
    await browser?.close();
    serverChild?.kill('SIGTERM');
    if (tempDir) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('auto-moves merged and closed PR Review cards via column Sync and supports modal Check Status', async (t) => {
    if (!browser) {
      t.skip(skipReason ?? 'Browser unavailable');
      return;
    }

    const page = await browser.newPage();
    try {
      await page.goto(baseUrl, { waitUntil: 'networkidle' });

      const columnByTitle = (title: string) =>
        page.locator('section[data-testid="column"]').filter({
          has: page.locator('[data-testid="column-title"]', { hasText: title }),
        });

      const prReviewCol = columnByTitle('PR Review');
      const doneCol = columnByTitle('Done');
      const triageCol = columnByTitle('Triage');

      // Initial state: all 4 cards start in PR Review
      await prReviewCol
        .locator('[data-testid="card-title"]', { hasText: 'Merged PR card' })
        .waitFor();
      await prReviewCol
        .locator('[data-testid="card-title"]', { hasText: 'Closed PR card' })
        .waitFor();
      await prReviewCol
        .locator('[data-testid="card-title"]', {
          hasText: 'Conflicting PR card',
        })
        .waitFor();
      await prReviewCol
        .locator('[data-testid="card-title"]', {
          hasText: 'Untracked PR Review card',
        })
        .waitFor();

      // Click PR Review column Sync button -> auto-moves merged -> Done, closed -> Triage, badges conflict
      await prReviewCol
        .locator('button[data-testid="column-sync-btn"]')
        .click();

      await doneCol
        .locator('[data-testid="card-title"]', { hasText: 'Merged PR card' })
        .waitFor({ timeout: 5000 });
      await triageCol
        .locator('[data-testid="card-title"]', { hasText: 'Closed PR card' })
        .waitFor({ timeout: 5000 });

      // Success banner confirms both auto-moves
      const bannerText = await page
        .locator('[data-testid="sync-banner-success"]')
        .textContent();
      assert.match(
        bannerText ?? '',
        /Auto-synced: moved 1 merged PR to Done and moved 1 closed PR to Triage\./,
      );

      // Conflicting PR stays in PR Review with red Conflicts status badge, colored card, and compact Resolve Conflict button
      const conflictCardEl = prReviewCol
        .locator('[data-testid="card"]')
        .filter({
          has: page.locator('[data-testid="card-title"]', {
            hasText: 'Conflicting PR card',
          }),
        });
      assert.equal(
        await conflictCardEl
          .locator('[data-testid="card-pr-status"][data-tone="conflict"]')
          .textContent(),
        'Conflicts',
      );
      assert.equal(
        await conflictCardEl.evaluate((el: Element) =>
          el.classList.contains('card-conflict'),
        ),
        true,
      );
      assert.equal(
        await conflictCardEl
          .locator('[data-testid="card-pr-pill"]')
          .evaluate((el: Element) =>
            el.classList.contains('card-pr-pill-conflict'),
          ),
        true,
      );
      assert.equal(
        await conflictCardEl
          .locator('button[data-testid="card-resolve-btn"]')
          .isVisible(),
        true,
      );

      // Healthy Open PR card has Open badge, no conflict coloring, and no card-level Resolve Conflict button
      const cleanOpenCardEl = prReviewCol
        .locator('[data-testid="card"]')
        .filter({
          has: page.locator('[data-testid="card-title"]', {
            hasText: 'Clean Open PR card',
          }),
        });
      assert.equal(
        await cleanOpenCardEl
          .locator('[data-testid="card-pr-status"][data-tone="open"]')
          .textContent(),
        'Open',
      );
      assert.equal(
        await cleanOpenCardEl.evaluate((el: Element) =>
          el.classList.contains('card-conflict'),
        ),
        false,
      );
      assert.equal(
        await cleanOpenCardEl
          .locator('button[data-testid="card-resolve-btn"]')
          .count(),
        0,
      );

      // Conflict badge uses distinct red danger color compared to Open badge
      const conflictBg = await conflictCardEl
        .locator('[data-testid="card-pr-status"][data-tone="conflict"]')
        .evaluate((el: Element) => getComputedStyle(el).backgroundColor);
      const openBg = await cleanOpenCardEl
        .locator('[data-testid="card-pr-status"][data-tone="open"]')
        .evaluate((el: Element) => getComputedStyle(el).backgroundColor);
      assert.notEqual(conflictBg, openBg);
      assert.match(conflictBg, /239,\s*68,\s*68/);

      // Now simulate PR #103 being merged on GitHub, open the card modal, and click Check Status
      const currentPrs = JSON.parse(
        fs.readFileSync(fixtureFile, 'utf8'),
      ) as Array<Record<string, unknown>>;
      for (const pr of currentPrs) {
        if (pr.number === 103) {
          pr.state = 'MERGED';
          pr.mergedAt = '2026-12-28T04:00:00Z';
        }
      }
      fs.writeFileSync(fixtureFile, JSON.stringify(currentPrs), 'utf8');

      await conflictCardEl.locator('[data-testid="card-title"]').click();
      const modal = page.locator('[data-testid="modal"]');
      await modal.waitFor();
      await modal.getByRole('button', { name: 'Check Status' }).click();

      await modal
        .locator('[data-testid="pr-sync-feedback"][data-tone="success"]')
        .filter({ hasText: 'PR #103 is merged — auto-moved to Done.' })
        .waitFor({ timeout: 5000 });
      assert.equal(
        await modal.locator('select[data-testid="status-select"]').inputValue(),
        'done',
      );
      assert.equal(
        await modal
          .locator('[data-testid="card-pr-status"][data-tone="merged"]')
          .textContent(),
        'Merged',
      );

      await modal.getByRole('button', { name: 'Close card modal' }).click();
      await doneCol
        .locator('[data-testid="card-title"]', {
          hasText: 'Conflicting PR card',
        })
        .waitFor({ timeout: 5000 });

      // Open the untracked card without a PR link and click Check Status -> warning feedback
      const untrackedCardEl = prReviewCol
        .locator('[data-testid="card"]')
        .filter({
          has: page.locator('[data-testid="card-title"]', {
            hasText: 'Untracked PR Review card',
          }),
        });
      await untrackedCardEl.click();
      await modal.waitFor();
      await modal.getByRole('button', { name: 'Check Status' }).click();
      await modal
        .locator('[data-testid="pr-sync-feedback"][data-tone="warning"]')
        .filter({ hasText: 'No GitHub PR linked yet' })
        .waitFor({ timeout: 5000 });
    } finally {
      await page.close();
    }
  });

  it('triggers conflict resolution from the small button on a conflicting card without opening the modal', async (t) => {
    if (!browser) {
      t.skip(skipReason ?? 'Browser unavailable');
      return;
    }

    const page = await browser.newPage();
    try {
      await page.goto(baseUrl, { waitUntil: 'networkidle' });

      const columnByTitle = (title: string) =>
        page.locator('section[data-testid="column"]').filter({
          has: page.locator('[data-testid="column-title"]', { hasText: title }),
        });

      const prReviewCol = columnByTitle('PR Review');
      const inProgressCol = columnByTitle('In Progress');

      const quickCardEl = prReviewCol.locator('[data-testid="card"]').filter({
        has: page.locator('[data-testid="card-title"]', {
          hasText: 'Quick Resolve Conflict card',
        }),
      });
      await quickCardEl.waitFor({ timeout: 5000 });
      assert.equal(
        await quickCardEl
          .locator('[data-testid="card-pr-status"][data-tone="conflict"]')
          .textContent(),
        'Conflicts',
      );
      assert.equal(
        await quickCardEl.evaluate((el: Element) =>
          el.classList.contains('card-conflict'),
        ),
        true,
      );

      // With empty repoPath, clicking the card button surfaces an error banner and does NOT open the modal
      await quickCardEl
        .locator('button[data-testid="card-resolve-btn"]')
        .click();
      const errorBanner = page.locator('[data-testid="sync-banner-error"]');
      await errorBanner
        .filter({ hasText: 'Resolve conflict failed:' })
        .waitFor({ timeout: 5000 });
      assert.equal(await page.locator('[data-testid="modal"]').count(), 0);
      await errorBanner
        .getByRole('button', { name: 'Dismiss resolve conflict error' })
        .click();
      await errorBanner.waitFor({ state: 'detached', timeout: 5000 });

      // Configure a valid repoPath and a short agent command so conflict resolution runs visibly
      const cfgRes = await fetch(`${baseUrl}/api/config`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          repoPath: tempDir,
          agentCommand: 'node -e setTimeout(()=>process.exit(0),500)',
          autoPickDelaySec: 60,
          autoPickupPaused: true,
        }),
      });
      assert.equal(cfgRes.ok, true);

      // Click the small Resolve Conflict button on the card -> moves directly to In Progress without opening modal
      await quickCardEl
        .locator('button[data-testid="card-resolve-btn"]')
        .click();
      assert.equal(await page.locator('[data-testid="modal"]').count(), 0);

      const runningCardEl = inProgressCol
        .locator('[data-testid="card"]')
        .filter({
          has: page.locator('[data-testid="card-title"]', {
            hasText: 'Quick Resolve Conflict card',
          }),
        });
      await runningCardEl.waitFor({ timeout: 5000 });
      assert.equal(
        await runningCardEl
          .locator('[data-testid="card-status-pill"][data-variant="resolving"]')
          .textContent(),
        'Resolving conflicts',
      );
      assert.equal(
        await runningCardEl
          .locator('button[data-testid="card-resolve-btn"]')
          .count(),
        0,
      );

      // Once the agent completes, card returns to PR Review
      await quickCardEl.waitFor({ timeout: 5000 });

      // Simulate GitHub reporting conflicts resolved (MERGEABLE + CLEAN) and re-sync -> red highlight & button clear
      const currentPrs = JSON.parse(
        fs.readFileSync(fixtureFile, 'utf8'),
      ) as Array<Record<string, unknown>>;
      for (const pr of currentPrs) {
        if (pr.number === 105) {
          pr.mergeable = 'MERGEABLE';
          pr.mergeStateStatus = 'CLEAN';
        }
      }
      fs.writeFileSync(fixtureFile, JSON.stringify(currentPrs), 'utf8');

      await prReviewCol
        .locator('button[data-testid="column-sync-btn"]')
        .click();
      await quickCardEl
        .locator('[data-testid="card-pr-status"][data-tone="open"]')
        .waitFor({ timeout: 5000 });
      assert.equal(
        await quickCardEl.evaluate((el: Element) =>
          el.classList.contains('card-conflict'),
        ),
        false,
      );
      assert.equal(
        await quickCardEl
          .locator('button[data-testid="card-resolve-btn"]')
          .count(),
        0,
      );
    } finally {
      await page.close();
    }
  });
});
