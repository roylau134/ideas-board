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
      // retry until listening
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Ideas Board server did not become ready at ${baseUrl}`);
}

async function startTestServer(): Promise<TestServer> {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-board-e2e-'));
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const tsxBin = path.join(process.cwd(), 'node_modules', '.bin', 'tsx');

  const child: ChildProcess = spawn(tsxBin, ['server/index.ts'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(port),
      IDEAS_BOARD_DATA_FILE: path.join(tempDir, 'state.json'),
      IDEAS_BOARD_SYNC_INTERVAL_MS: '0',
    },
    stdio: 'pipe',
  });

  await waitForServer(baseUrl);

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

async function configureBoard(
  baseUrl: string,
  config: {
    repoPath: string;
    agentCommand: string;
    autoPickDelaySec?: number;
    autoPickupPaused?: boolean;
  },
): Promise<void> {
  const res = await fetch(`${baseUrl}/api/config`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      autoPickDelaySec: 60,
      autoPickupPaused: false,
      ...config,
    }),
  });
  expect(res.ok).toBe(true);
}

async function createCard(
  baseUrl: string,
  input: {
    title: string;
    description?: string;
    column?: string;
    prUrl?: string;
    comments?: string[];
  },
): Promise<{ id: string }> {
  const createRes = await fetch(`${baseUrl}/api/cards`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: input.title,
      description: input.description ?? '',
      column: input.column ?? 'pr_review',
    }),
  });
  expect(createRes.status).toBe(201);
  const card = (await createRes.json()) as { id: string };

  if (input.prUrl) {
    const patchRes = await fetch(`${baseUrl}/api/cards/${card.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prUrl: input.prUrl }),
    });
    expect(patchRes.ok).toBe(true);
  }

  for (const text of input.comments ?? []) {
    const cmtRes = await fetch(`${baseUrl}/api/cards/${card.id}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    });
    expect(cmtRes.status).toBe(201);
  }

  return card;
}

test.describe('Resolve Conflict Web UI', () => {
  let srv: TestServer;

  test.beforeEach(async () => {
    srv = await startTestServer();
  });

  test.afterEach(async () => {
    await srv.close();
  });

  test('shows immediate Starting state, live progress, pinned banner, and completion in modal', async ({
    page,
  }) => {
    const mockAgent = path.join(srv.tempDir, 'resolve-success.mjs');
    fs.writeFileSync(
      mockAgent,
      [
        `console.log(JSON.stringify({ type: 'init', model: 'Gemini Neon' }));`,
        `setTimeout(() => {`,
        `  console.log(JSON.stringify({ type: 'tool_use', tool_name: 'run_command', parameters: { CommandLine: 'git fetch origin && git merge origin/main' } }));`,
        `}, 450);`,
        `setTimeout(() => {`,
        `  console.log(JSON.stringify({ type: 'result', status: 'success', result: 'Resolved all merge conflicts.' }));`,
        `  process.exit(0);`,
        `}, 1400);`,
      ].join('\n'),
      'utf8',
    );

    await configureBoard(srv.baseUrl, {
      repoPath: srv.tempDir,
      agentCommand: `node ${mockAgent}`,
    });

    await createCard(srv.baseUrl, {
      title: 'Conflicted PR #13',
      description: 'Verify UI feedback when clicking Resolve Conflict.',
      column: 'pr_review',
      prUrl: 'https://github.com/roylau134/ideas-board/pull/13',
      comments: [
        'Comment 1: Initial PR opened',
        'Comment 2: Another PR merged into main causing conflicts',
        'Comment 3: Please resolve conflicts cleanly',
      ],
    });

    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(err.message));

    await page.goto(srv.baseUrl);
    await expect(page.locator('.badge')).toHaveText('Live');

    const prReviewColumn = page.locator('.column', { hasText: 'PR Review' });
    const inProgressColumn = page.locator('.column', { hasText: 'In Progress' });
    await expect(prReviewColumn.locator('.card', { hasText: 'Conflicted PR #13' })).toBeVisible();

    await prReviewColumn.locator('.card', { hasText: 'Conflicted PR #13' }).click();
    const modal = page.locator('.modal');
    await expect(modal).toBeVisible();

    // Delay POST /resolve-conflict briefly so we can assert immediate client-side "Starting..." feedback
    await page.route('**/api/cards/*/resolve-conflict', async (route) => {
      await new Promise((r) => setTimeout(r, 350));
      await route.continue();
    });

    const resolveBtn = modal.getByRole('button', { name: /Resolve Conflict/i });
    await expect(resolveBtn).toBeEnabled();
    await resolveBtn.click();

    // Immediate feedback before HTTP response completes
    await expect(modal.locator('.modal-footer .btn-warning')).toHaveText('Starting...');
    await expect(modal.locator('.modal-footer .btn-warning')).toBeDisabled();
    await expect(modal.locator('.modal-header .status-pill')).toHaveText('Starting conflict fix');
    await expect(modal.locator('.modal-feedback-banner')).toContainText(
      'Starting conflict resolution',
    );

    // Live running feedback after 202 + WebSocket updates
    await expect(modal.locator('.modal-footer .btn-warning')).toHaveText('Resolving Conflicts...');
    await expect(modal.locator('.modal-header .status-pill')).toHaveText('Resolving conflicts');
    await expect(modal.locator('select.select')).toHaveValue('in_progress');
    await expect(modal.getByRole('button', { name: 'Kill Agent' })).toBeVisible();
    await expect(modal.getByRole('button', { name: /Run Agent Now/i })).toBeDisabled();

    const banner = modal.locator('.modal-feedback-banner');
    await expect(banner).toBeVisible();
    await expect(banner).toContainText('Resolving merge conflicts');
    await expect(banner).toContainText('Moved to In Progress');
    await expect(banner).toContainText('PID');
    await expect(banner).toContainText('git fetch origin && git merge origin/main');

    const progressPanel = modal.locator('.progress-panel');
    await expect(progressPanel).toContainText('Resolving Merge Conflicts');
    await expect(progressPanel).toContainText('Resolve Conflict');

    // Completion feedback & return to PR Review
    await expect(banner).toContainText('Merge conflicts resolved', { timeout: 10_000 });
    await expect(modal.locator('select.select')).toHaveValue('pr_review');
    await expect(modal.locator('.modal-footer .btn-warning')).toHaveText('Resolve Conflict');
    await expect(modal.locator('.modal-footer .btn-warning')).toBeEnabled();
    await expect(progressPanel).toContainText('Last Conflict Resolution');
    await expect(progressPanel).toContainText('Completed');

    await modal.getByRole('button', { name: 'Close card modal' }).click();
    await expect(prReviewColumn.locator('.card', { hasText: 'Conflicted PR #13' })).toBeVisible();
    await expect(inProgressColumn.locator('.card', { hasText: 'Conflicted PR #13' })).toHaveCount(
      0,
    );
    expect(consoleErrors).toEqual([]);
  });

  test('renders board card badges and Kill button inside card bounds without clipping and preserves completion banner on modal reopen', async ({
    page,
  }) => {
    const mockAgent = path.join(srv.tempDir, 'resolve-reopen.mjs');
    fs.writeFileSync(
      mockAgent,
      [
        `console.log(JSON.stringify({ type: 'tool_use', tool_name: 'run_command', parameters: { CommandLine: 'git rebase origin/main' } }));`,
        `setTimeout(() => process.exit(0), 2200);`,
      ].join('\n'),
      'utf8',
    );

    await configureBoard(srv.baseUrl, {
      repoPath: srv.tempDir,
      agentCommand: `node ${mockAgent}`,
    });

    await createCard(srv.baseUrl, {
      title: 'Layout & Reopen PR #13',
      column: 'pr_review',
      prUrl: 'https://github.com/roylau134/ideas-board/pull/13',
    });

    await page.goto(srv.baseUrl);
    await page.locator('.card', { hasText: 'Layout & Reopen PR #13' }).click();
    await page.getByRole('button', { name: 'Resolve Conflict' }).click();
    await expect(page.locator('.modal-footer .btn-warning')).toHaveText('Resolving Conflicts...');

    // Close modal while actively resolving to inspect the board card layout
    await page.getByRole('button', { name: 'Close card modal' }).click();

    const inProgressCol = page.locator('.column', { hasText: 'In Progress' });
    const runningCard = inProgressCol.locator('.card', { hasText: 'Layout & Reopen PR #13' });
    await expect(runningCard).toBeVisible();
    await expect(runningCard.locator('.status-pill')).toHaveText('Resolving conflicts');
    await expect(runningCard.locator('.card-mode-tag')).toHaveText('Resolve Conflict');
    const killBtn = runningCard.locator('.card-stop-btn');
    await expect(killBtn).toBeVisible();

    // Verify neither the Resolving conflicts badge nor the Kill button overflows the card bounds
    const cardBox = await runningCard.boundingBox();
    const badgeBox = await runningCard.locator('.status-pill').boundingBox();
    const killBox = await killBtn.boundingBox();
    expect(cardBox).not.toBeNull();
    expect(badgeBox).not.toBeNull();
    expect(killBox).not.toBeNull();
    expect(badgeBox!.x + badgeBox!.width).toBeLessThanOrEqual(cardBox!.x + cardBox!.width + 1);
    expect(killBox!.x + killBox!.width).toBeLessThanOrEqual(cardBox!.x + cardBox!.width + 1);

    // Reopen modal while still running, then wait for completion -> banner should show success
    await runningCard.click();
    await expect(page.locator('.modal-feedback-banner')).toContainText('Resolving merge conflicts');
    await expect(page.locator('.modal-feedback-banner')).toContainText('Merge conflicts resolved', {
      timeout: 10_000,
    });
  });

  test('keeps Resolve Conflict button visible and active for cards without prUrl after moving to In Progress', async ({
    page,
  }) => {
    const mockAgent = path.join(srv.tempDir, 'resolve-no-pr.mjs');
    fs.writeFileSync(mockAgent, 'setTimeout(() => process.exit(0), 1200);\n', 'utf8');

    await configureBoard(srv.baseUrl, {
      repoPath: srv.tempDir,
      agentCommand: `node ${mockAgent}`,
    });

    await createCard(srv.baseUrl, {
      title: 'No PR URL Card',
      column: 'pr_review',
    });

    await page.goto(srv.baseUrl);
    await page.locator('.card', { hasText: 'No PR URL Card' }).click();

    const modal = page.locator('.modal');
    const resolveBtn = modal.locator('.modal-footer .btn-warning');
    await expect(resolveBtn).toHaveText('Resolve Conflict');
    await resolveBtn.click();

    // Moves to in_progress with no prUrl, yet button stays visible & spinning
    await expect(modal.locator('select.select')).toHaveValue('in_progress');
    await expect(resolveBtn).toBeVisible();
    await expect(resolveBtn).toHaveText('Resolving Conflicts...');
    await expect(resolveBtn).toBeDisabled();
    await expect(modal.locator('.modal-feedback-banner')).toContainText(
      'Resolving merge conflicts',
    );

    await expect(modal.locator('.modal-feedback-banner')).toContainText('Merge conflicts resolved', {
      timeout: 10_000,
    });
  });

  test('updates UI immediately from HTTP 202 even when WebSocket is unavailable', async ({
    page,
  }) => {
    const mockAgent = path.join(srv.tempDir, 'resolve-no-ws.mjs');
    fs.writeFileSync(mockAgent, 'setTimeout(() => process.exit(0), 1500);\n', 'utf8');

    await configureBoard(srv.baseUrl, {
      repoPath: srv.tempDir,
      agentCommand: `node ${mockAgent}`,
    });

    await createCard(srv.baseUrl, {
      title: 'Offline WS Fallback Card',
      column: 'pr_review',
      prUrl: 'https://github.com/roylau134/ideas-board/pull/99',
    });

    // Block WebSocket upgrades so the page only has HTTP fetch
    await page.routeWebSocket('**/ws', (ws) => {
      ws.close();
    });

    await page.goto(srv.baseUrl);
    await expect(page.locator('.badge')).toHaveText('Disconnected');

    await page.locator('.card', { hasText: 'Offline WS Fallback Card' }).click();
    const modal = page.locator('.modal');
    await modal.getByRole('button', { name: 'Resolve Conflict' }).click();

    // Must immediately show running UI from the POST 202 response without waiting for 5s poll
    await expect(modal.locator('.modal-footer .btn-warning')).toHaveText('Resolving Conflicts...');
    await expect(modal.locator('.modal-header .status-pill')).toHaveText('Resolving conflicts');
    await expect(modal.locator('select.select')).toHaveValue('in_progress');
    await expect(modal.locator('.modal-feedback-banner')).toContainText(
      'Resolving merge conflicts',
    );
  });

  test('supports killing an active conflict resolution run and displays stopped banner', async ({
    page,
  }) => {
    const longAgent = path.join(srv.tempDir, 'resolve-long.mjs');
    fs.writeFileSync(longAgent, 'setInterval(() => {}, 1000);\n', 'utf8');

    await configureBoard(srv.baseUrl, {
      repoPath: srv.tempDir,
      agentCommand: `node ${longAgent}`,
    });

    await createCard(srv.baseUrl, {
      title: 'Killable Conflict Card',
      column: 'pr_review',
      prUrl: 'https://github.com/roylau134/ideas-board/pull/42',
    });

    await page.goto(srv.baseUrl);
    await page.locator('.card', { hasText: 'Killable Conflict Card' }).click();
    const modal = page.locator('.modal');
    await modal.getByRole('button', { name: 'Resolve Conflict' }).click();
    await expect(modal.locator('.modal-footer .btn-warning')).toHaveText('Resolving Conflicts...');

    await modal.getByRole('button', { name: 'Kill Agent' }).click();

    await expect(modal.locator('.modal-feedback-banner')).toContainText(
      'Conflict resolution stopped',
      { timeout: 10_000 },
    );
    await expect(modal.getByRole('button', { name: 'Kill Agent' })).toHaveCount(0);
    await expect(modal.locator('.modal-footer .btn-warning')).toHaveText('Resolve Conflict');
    await expect(modal.locator('.modal-footer .btn-warning')).toBeEnabled();
  });

  test('shows pinned error banners for invalid repoPath, empty agentCommand, and non-zero exit', async ({
    page,
  }) => {
    // 1) Invalid repoPath -> immediate 400 error banner
    await configureBoard(srv.baseUrl, {
      repoPath: path.join(srv.tempDir, 'missing-repo'),
      agentCommand: 'node -e process.exit(0)',
    });

    await createCard(srv.baseUrl, {
      title: 'Error Feedback Card',
      column: 'pr_review',
      prUrl: 'https://github.com/roylau134/ideas-board/pull/55',
    });

    await page.goto(srv.baseUrl);
    await page.locator('.card', { hasText: 'Error Feedback Card' }).click();
    const modal = page.locator('.modal');
    await modal.getByRole('button', { name: 'Resolve Conflict' }).click();

    const banner = modal.locator('.modal-feedback-banner');
    await expect(banner).toBeVisible();
    await expect(banner).toContainText('Action failed');
    await expect(banner).toContainText(/invalid or missing local repo path/i);
    await expect(modal.locator('.modal-header .status-pill')).toHaveText('Error');
    await expect(modal.locator('.modal-footer .btn-warning')).toBeEnabled();

    // 2) Empty agentCommand -> immediate 400 error banner (must not hang in running)
    await configureBoard(srv.baseUrl, {
      repoPath: srv.tempDir,
      agentCommand: '   ',
    });
    await modal.getByRole('button', { name: 'Resolve Conflict' }).click();
    await expect(banner).toContainText('Action failed');
    await expect(banner).toContainText(/local agent CLI command is empty/i);
    await expect(modal.locator('.modal-footer .btn-warning')).toBeEnabled();

    // 3) Non-zero exit -> shows running then Conflict resolution failed
    const failingAgent = path.join(srv.tempDir, 'resolve-fail.mjs');
    fs.writeFileSync(
      failingAgent,
      'console.error("merge conflict could not be resolved"); setTimeout(() => process.exit(2), 350);\n',
      'utf8',
    );
    await configureBoard(srv.baseUrl, {
      repoPath: srv.tempDir,
      agentCommand: `node ${failingAgent}`,
    });

    await modal.getByRole('button', { name: 'Resolve Conflict' }).click();
    await expect(banner).toContainText('Conflict resolution failed', { timeout: 10_000 });
    await expect(banner).toContainText('Exited with code 2');
    await expect(modal.locator('.modal-header .status-pill')).toHaveText('Error');
  });

  test('allows manual Resolve Conflict while LLM auto-pickup is paused', async ({ page }) => {
    const mockAgent = path.join(srv.tempDir, 'resolve-paused.mjs');
    fs.writeFileSync(mockAgent, 'setTimeout(() => process.exit(0), 500);\n', 'utf8');

    await configureBoard(srv.baseUrl, {
      repoPath: srv.tempDir,
      agentCommand: `node ${mockAgent}`,
      autoPickupPaused: true,
    });

    await createCard(srv.baseUrl, {
      title: 'Manual Resolve While Paused',
      column: 'pr_review',
      prUrl: 'https://github.com/roylau134/ideas-board/pull/77',
    });

    await page.goto(srv.baseUrl);
    await expect(page.locator('.sync-banner-warning')).toContainText('LLM auto-pickup paused');

    await page.locator('.card', { hasText: 'Manual Resolve While Paused' }).click();
    const modal = page.locator('.modal');
    await modal.getByRole('button', { name: 'Resolve Conflict' }).click();

    await expect(modal.locator('.modal-feedback-banner')).toContainText(
      'Resolving merge conflicts',
    );
    await expect(modal.locator('.modal-feedback-banner')).toContainText('Merge conflicts resolved', {
      timeout: 10_000,
    });
  });
});
