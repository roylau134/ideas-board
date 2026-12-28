import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';

interface MockPrRecord {
  number: number;
  state: 'OPEN' | 'MERGED' | 'CLOSED';
  isDraft?: boolean;
  url?: string;
  headRefName?: string;
  mergeable?: 'MERGEABLE' | 'CONFLICTING' | 'UNKNOWN';
  reviewDecision?: 'APPROVED' | 'CHANGES_REQUESTED' | 'REVIEW_REQUIRED' | '';
  mergedAt?: string | null;
}

interface TestServer {
  baseUrl: string;
  tempDir: string;
  repoDir: string;
  ghFixtureFile: string;
  setMockPrs: (prs: MockPrRecord[]) => void;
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
      // retry until server listens
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Ideas Board server did not become ready at ${baseUrl}`);
}

function createFakeGhBinary(binDir: string, fixtureFile: string): void {
  fs.mkdirSync(binDir, { recursive: true });
  const ghPath = path.join(binDir, 'gh');
  const script = [
    `#!${process.execPath}`,
    `import fs from 'node:fs';`,
    `const args = process.argv.slice(2);`,
    `const prs = JSON.parse(fs.readFileSync(${JSON.stringify(fixtureFile)}, 'utf8'));`,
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
  ].join('\n');
  fs.writeFileSync(ghPath, script, { mode: 0o755 });
}

function createMockGitRepo(repoDir: string, remoteUrl: string): void {
  fs.mkdirSync(repoDir, { recursive: true });
  execFileSync('git', ['init'], { cwd: repoDir, stdio: 'ignore' });
  execFileSync('git', ['remote', 'add', 'origin', remoteUrl], { cwd: repoDir, stdio: 'ignore' });
}

async function startTestServer(options: {
  initialCards: Array<Record<string, unknown>>;
  initialPrs: MockPrRecord[];
  syncIntervalMs?: number;
  withGitRepo?: boolean;
}): Promise<TestServer> {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-board-pr-e2e-'));
  const binDir = path.join(tempDir, 'bin');
  const repoDir = path.join(tempDir, 'repo');
  const ghFixtureFile = path.join(tempDir, 'prs.json');
  const dataFile = path.join(tempDir, 'state.json');

  if (options.withGitRepo) {
    createMockGitRepo(repoDir, 'https://github.com/acme/ideas-board.git');
  } else {
    fs.mkdirSync(repoDir, { recursive: true });
  }

  fs.writeFileSync(ghFixtureFile, JSON.stringify(options.initialPrs, null, 2), 'utf8');
  createFakeGhBinary(binDir, ghFixtureFile);

  const initialState = {
    config: {
      repoPath: repoDir,
      repoPrompt: '',
      agentCommand: 'node -e process.exit(0)',
      autoPickDelaySec: 60,
      autoPickupPaused: true,
    },
    cards: options.initialCards,
  };
  fs.writeFileSync(dataFile, JSON.stringify(initialState, null, 2), 'utf8');

  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const tsxBin = path.join(process.cwd(), 'node_modules', '.bin', 'tsx');

  const child: ChildProcess = spawn(tsxBin, ['server/index.ts'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PATH: `${binDir}${path.delimiter}${process.env.PATH ?? ''}`,
      PORT: String(port),
      IDEAS_BOARD_DATA_FILE: dataFile,
      IDEAS_BOARD_SYNC_INTERVAL_MS: String(options.syncIntervalMs ?? 0),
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
    repoDir,
    ghFixtureFile,
    setMockPrs(prs: MockPrRecord[]) {
      fs.writeFileSync(ghFixtureFile, JSON.stringify(prs, null, 2), 'utf8');
    },
    async close() {
      if (!child.killed && child.exitCode === null) {
        child.kill('SIGTERM');
        await new Promise<void>((resolve) => {
          const timer = setTimeout(() => {
            if (child.exitCode === null) child.kill('SIGKILL');
            resolve();
          }, 2000);
          child.once('exit', () => {
            clearTimeout(timer);
            resolve();
          });
        });
      }
      fs.rmSync(tempDir, { recursive: true, force: true });
    },
  };
}

function columnSection(page: import('@playwright/test').Page, title: string) {
  return page.locator('section.column').filter({
    has: page.locator('.column-title', { hasText: new RegExp(`^${title}$`) }),
  });
}

test.describe('PR Review auto-move & live PR status UI', () => {
  test('Sync button in PR Review auto-moves merged -> Done, closed -> Triage, and displays Conflicts badge', async ({
    page,
  }) => {
    const now = new Date().toISOString();
    const server = await startTestServer({
      initialCards: [
        {
          id: 'card_merged',
          title: 'Merged Feature Card',
          description: 'Should move to Done',
          column: 'pr_review',
          prUrl: 'https://github.com/acme/ideas-board/pull/101',
          agentStatus: 'idle',
          comments: [],
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'card_closed',
          title: 'Closed Experiment Card',
          description: 'Should move to Triage',
          column: 'pr_review',
          prUrl: 'https://github.com/acme/ideas-board/pull/102',
          agentStatus: 'idle',
          comments: [],
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'card_conflict',
          title: 'Conflicting Open Card',
          description: 'Should stay in PR Review with Conflicts badge',
          column: 'pr_review',
          prUrl: 'https://github.com/acme/ideas-board/pull/103',
          agentStatus: 'idle',
          comments: [],
          createdAt: now,
          updatedAt: now,
        },
      ],
      initialPrs: [
        {
          number: 101,
          state: 'MERGED',
          mergedAt: now,
          url: 'https://github.com/acme/ideas-board/pull/101',
        },
        {
          number: 102,
          state: 'CLOSED',
          url: 'https://github.com/acme/ideas-board/pull/102',
        },
        {
          number: 103,
          state: 'OPEN',
          mergeable: 'CONFLICTING',
          url: 'https://github.com/acme/ideas-board/pull/103',
        },
      ],
    });

    try {
      await page.goto(server.baseUrl);

      const prReviewCol = columnSection(page, 'PR Review');
      const doneCol = columnSection(page, 'Done');
      const triageCol = columnSection(page, 'Triage');

      await expect(prReviewCol.locator('.card')).toHaveCount(3);
      await prReviewCol.getByRole('button', { name: 'Sync' }).click();

      await expect(doneCol.locator('.card-title', { hasText: 'Merged Feature Card' })).toBeVisible();
      await expect(
        triageCol.locator('.card-title', { hasText: 'Closed Experiment Card' }),
      ).toBeVisible();
      await expect(
        prReviewCol.locator('.card-title', { hasText: 'Conflicting Open Card' }),
      ).toBeVisible();
      await expect(prReviewCol.locator('.card-pr-status', { hasText: 'Conflicts' })).toBeVisible();

      await expect(page.locator('.sync-banner-success')).toContainText(
        'Auto-synced: moved 1 merged PR to Done and moved 1 closed PR to Triage.',
      );
    } finally {
      await server.close();
    }
  });

  test('discovers untracked PR Review card via branch mention and auto-moves it to Done', async ({
    page,
  }) => {
    const now = new Date().toISOString();
    const server = await startTestServer({
      withGitRepo: true,
      initialCards: [
        {
          id: 'card_branch_only',
          title: 'Untracked Stuck Card',
          description: 'No PR URL stored yet',
          column: 'pr_review',
          agentStatus: 'idle',
          comments: [
            {
              id: 'cmt_1',
              author: 'agent',
              text: 'Implemented fix on branch `feat/stuck-branch` and opened PR.',
              createdAt: now,
            },
          ],
          createdAt: now,
          updatedAt: now,
        },
      ],
      initialPrs: [
        {
          number: 205,
          state: 'MERGED',
          mergedAt: now,
          headRefName: 'feat/stuck-branch',
          url: 'https://github.com/acme/ideas-board/pull/205',
        },
      ],
    });

    try {
      await page.goto(server.baseUrl);

      const prReviewCol = columnSection(page, 'PR Review');
      const doneCol = columnSection(page, 'Done');

      await expect(prReviewCol.locator('.column-warning-pill')).toHaveText('1 no PR');
      await expect(prReviewCol.locator('.card-pr-missing')).toContainText('No PR link');

      await prReviewCol.getByRole('button', { name: 'Sync' }).click();

      await expect(doneCol.locator('.card-title', { hasText: 'Untracked Stuck Card' })).toBeVisible();
      await expect(doneCol.locator('.card-pr-pill', { hasText: 'PR #205' })).toBeVisible();
      await expect(prReviewCol.locator('.column-warning-pill')).toHaveCount(0);
    } finally {
      await server.close();
    }
  });

  test('Card Modal Check Status saves draft PR URL, shows Approved badge, and auto-moves to Done on merge', async ({
    page,
  }) => {
    const now = new Date().toISOString();
    const server = await startTestServer({
      initialCards: [
        {
          id: 'card_modal_sync',
          title: 'Modal Check Status Card',
          description: 'Test per-card Check Status button',
          column: 'pr_review',
          agentStatus: 'idle',
          comments: [],
          createdAt: now,
          updatedAt: now,
        },
      ],
      initialPrs: [
        {
          number: 301,
          state: 'OPEN',
          mergeable: 'MERGEABLE',
          reviewDecision: 'APPROVED',
          url: 'https://github.com/acme/ideas-board/pull/301',
        },
      ],
    });

    try {
      await page.goto(server.baseUrl);
      await page.locator('.card-title', { hasText: 'Modal Check Status Card' }).click();

      const modal = page.locator('.modal');
      await expect(modal).toBeVisible();

      const prInput = modal.getByPlaceholder('https://github.com/owner/repo/pull/123');
      await prInput.fill('https://github.com/acme/ideas-board/pull/301/files');
      await modal.getByRole('button', { name: 'Check Status' }).click();

      await expect(modal.locator('.pr-link')).toHaveText(
        'https://github.com/acme/ideas-board/pull/301',
      );
      await expect(modal.locator('.card-pr-status', { hasText: 'Approved' })).toBeVisible();
      await expect(modal.locator('select.select')).toHaveValue('pr_review');

      // Now PR #301 merges on GitHub; clicking Check Status again auto-moves the card to Done.
      server.setMockPrs([
        {
          number: 301,
          state: 'MERGED',
          mergedAt: new Date().toISOString(),
          url: 'https://github.com/acme/ideas-board/pull/301',
        },
      ]);

      await modal.getByRole('button', { name: 'Check Status' }).click();

      await expect(modal.locator('select.select')).toHaveValue('done');
      await expect(modal.locator('.card-pr-status', { hasText: 'Merged' })).toBeVisible();
      await expect(modal.locator('.comments')).toContainText('PR #301 is merged');

      // Close modal and confirm card is rendered under Done
      await modal.locator('.modal-header button').click();
      await expect(
        columnSection(page, 'Done').locator('.card-title', { hasText: 'Modal Check Status Card' }),
      ).toBeVisible();
    } finally {
      await server.close();
    }
  });

  test('background periodic sync automatically moves a stuck PR Review card to Done over WebSocket', async ({
    page,
  }) => {
    const now = new Date().toISOString();
    const server = await startTestServer({
      syncIntervalMs: 300,
      initialCards: [
        {
          id: 'card_auto_ws',
          title: 'Background Auto-Moved Card',
          description: 'Moves without user clicking Sync',
          column: 'pr_review',
          prUrl: 'https://github.com/acme/ideas-board/pull/401',
          agentStatus: 'idle',
          comments: [],
          createdAt: now,
          updatedAt: now,
        },
      ],
      initialPrs: [
        {
          number: 401,
          state: 'MERGED',
          mergedAt: now,
          url: 'https://github.com/acme/ideas-board/pull/401',
        },
      ],
    });

    try {
      await page.goto(server.baseUrl);
      const doneCol = columnSection(page, 'Done');
      await expect(
        doneCol.locator('.card-title', { hasText: 'Background Auto-Moved Card' }),
      ).toBeVisible();
      await expect(page.locator('.sync-banner-success')).toContainText(
        'Auto-synced: moved 1 merged PR to Done.',
      );
    } finally {
      await server.close();
    }
  });
});
