import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

import { expect, test } from '@playwright/test';

interface TestServer {
  baseUrl: string;
  tempDir: string;
  dataFile: string;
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

async function startTestServer(options?: {
  initialState?: Record<string, unknown>;
}): Promise<TestServer> {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-board-e2e-'));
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
    dataFile,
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
  let srv!: TestServer;

  test.beforeEach(async () => {
    srv = await startTestServer();
  });

  test.afterEach(async () => {
    await srv?.close();
  });

  test('runs full Resolve Conflict lifecycle with live progress, prompt verification, and completion UI', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    const promptFile = path.join(srv.tempDir, 'captured-prompt.txt');
    const mockAgent = path.join(srv.tempDir, 'resolve-success.mjs');
    fs.writeFileSync(
      mockAgent,
      [
        `import fs from 'node:fs';`,
        `fs.writeFileSync(${JSON.stringify(promptFile)}, process.argv.at(-1) ?? '', 'utf8');`,
        `console.log(JSON.stringify({ type: 'init', model: 'Test Model' }));`,
        `setTimeout(() => {`,
        `  console.log(JSON.stringify({ type: 'tool_use', tool_name: 'run_command', parameters: { CommandLine: 'git rebase origin/main' } }));`,
        `}, 250);`,
        `setTimeout(() => {`,
        `  console.log(JSON.stringify({ type: 'result', status: 'success', result: 'Resolved all merge conflicts cleanly' }));`,
        `  process.exit(0);`,
        `}, 900);`,
      ].join('\n'),
      'utf8',
    );

    await configureBoard(srv.baseUrl, {
      repoPath: srv.tempDir,
      agentCommand: `node ${mockAgent}`,
    });

    await createCard(srv.baseUrl, {
      title: 'Conflicted Feature PR',
      description: 'Has merge conflicts with main',
      column: 'pr_review',
      prUrl: 'https://github.com/roylau134/ideas-board/pull/99',
    });

    await page.goto(srv.baseUrl);
    await expect(
      page.locator('[data-testid="connection-badge"]', { hasText: 'Live' }),
    ).toBeVisible();

    const prReviewCol = page.locator('[data-testid="column"]', {
      has: page.locator('[data-testid="column-title"]', {
        hasText: 'PR Review',
      }),
    });
    const inProgressCol = page.locator('[data-testid="column"]', {
      has: page.locator('[data-testid="column-title"]', {
        hasText: 'In Progress',
      }),
    });

    const cardTile = prReviewCol.locator('[data-testid="card"]', {
      hasText: 'Conflicted Feature PR',
    });
    await expect(cardTile).toBeVisible();
    await cardTile.locator('[data-testid="card-title"]').click();

    const modal = page.locator('[data-testid="modal"]');
    await expect(modal).toBeVisible();

    const resolveBtn = modal.getByRole('button', { name: 'Resolve Conflict' });
    await expect(resolveBtn).toBeVisible();
    await expect(resolveBtn).toBeEnabled();

    const responsePromise = page.waitForResponse(
      (res) =>
        res.url().includes('/resolve-conflict') &&
        res.request().method() === 'POST',
    );
    await resolveBtn.click();
    const resolveRes = await responsePromise;
    expect(resolveRes.status()).toBe(202);

    // Immediate running feedback inside modal
    const warningBtn = modal.locator(
      '[data-testid="modal-footer"] [data-testid="resolve-conflict-btn"]',
    );
    await expect(warningBtn).toBeVisible();
    await expect(warningBtn).toBeDisabled();
    await expect(warningBtn).toHaveAttribute('aria-busy', 'true');
    await expect(warningBtn).toHaveText('Resolving Conflicts...');

    await expect(
      modal.locator(
        '[data-testid="modal-header"] [data-testid="card-status-pill"]',
      ),
    ).toHaveText('Resolving conflicts');
    await expect(
      modal.getByRole('button', { name: 'Kill Agent' }),
    ).toBeVisible();

    const banner = modal.locator('[data-testid="modal-feedback-banner"]');
    await expect(banner).toBeVisible();
    await expect(banner).toContainText('Resolving merge conflicts');
    await expect(banner).toContainText('Moved to In Progress');

    // Live progress panel and board column update
    await expect(modal.locator('[data-testid="progress-panel"]')).toContainText(
      'Resolving Merge Conflicts',
    );
    await expect(modal.locator('[data-testid="progress-panel"]')).toContainText(
      'git rebase origin/main',
    );
    await expect(
      inProgressCol.locator('[data-testid="card"]', {
        hasText: 'Conflicted Feature PR',
      }),
    ).toBeVisible();
    await expect(
      inProgressCol
        .locator('[data-testid="card"]', { hasText: 'Conflicted Feature PR' })
        .locator('[data-testid="card-status-pill"]'),
    ).toHaveText('Resolving conflicts');

    // Completion transition
    await expect(banner).toContainText('Merge conflicts resolved', {
      timeout: 10_000,
    });
    await expect(
      prReviewCol.locator('[data-testid="card"]', {
        hasText: 'Conflicted Feature PR',
      }),
    ).toBeVisible();
    await expect(modal.getByRole('button', { name: 'Kill Agent' })).toHaveCount(
      0,
    );
    await expect(warningBtn).toHaveText('Resolve Conflict');
    await expect(warningBtn).toBeEnabled();
    await expect(modal.locator('[data-testid="comments-list"]')).toContainText(
      'Merge conflicts resolved (exit 0)',
    );

    // Verify conflict prompt sent to agent included PR URL and conflict instruction
    const capturedPrompt = fs.readFileSync(promptFile, 'utf8');
    expect(capturedPrompt).toContain(
      'PR URL: https://github.com/roylau134/ideas-board/pull/99',
    );
    expect(capturedPrompt).toContain('Resolve any merge conflicts');
    expect(pageErrors).toEqual([]);
  });

  test('keeps Resolve Conflict visible without prUrl across modal close/reopen and shows completion banner', async ({
    page,
  }) => {
    const mockAgent = path.join(srv.tempDir, 'resolve-reopen.mjs');
    fs.writeFileSync(
      mockAgent,
      [
        `console.log('Fetching origin/main...');`,
        `setTimeout(() => process.exit(0), 1100);`,
      ].join('\n'),
      'utf8',
    );

    await configureBoard(srv.baseUrl, {
      repoPath: srv.tempDir,
      agentCommand: `node ${mockAgent}`,
    });

    await createCard(srv.baseUrl, {
      title: 'No PR Link Conflict Card',
      column: 'pr_review',
    });

    await page.goto(srv.baseUrl);
    await page
      .locator('[data-testid="card"]', { hasText: 'No PR Link Conflict Card' })
      .click();

    const modal = page.locator('[data-testid="modal"]');
    await modal.getByRole('button', { name: 'Resolve Conflict' }).click();
    await expect(
      modal.locator(
        '[data-testid="modal-footer"] [data-testid="resolve-conflict-btn"]',
      ),
    ).toHaveText('Resolving Conflicts...');

    // Close modal mid-run and inspect board card in In Progress
    await modal.getByRole('button', { name: 'Close card modal' }).click();
    await expect(modal).toHaveCount(0);

    const inProgressCol = page.locator('[data-testid="column"]', {
      has: page.locator('[data-testid="column-title"]', {
        hasText: 'In Progress',
      }),
    });
    const runningCard = inProgressCol.locator('[data-testid="card"]', {
      hasText: 'No PR Link Conflict Card',
    });
    await expect(runningCard).toBeVisible();
    await expect(
      runningCard.locator('[data-testid="card-status-pill"]'),
    ).toHaveText('Resolving conflicts');
    await expect(
      runningCard.locator('[data-testid="card-mode-tag"]'),
    ).toHaveText('Resolve Conflict');

    // Re-open while still running -> button remains visible and completion banner still shows on finish
    await runningCard.click();
    await expect(modal).toBeVisible();
    await expect(
      modal.locator(
        '[data-testid="modal-footer"] [data-testid="resolve-conflict-btn"]',
      ),
    ).toHaveText('Resolving Conflicts...');
    await expect(
      modal.locator('[data-testid="modal-feedback-banner"]'),
    ).toContainText('Merge conflicts resolved', {
      timeout: 10_000,
    });
  });

  test('keeps Resolve Conflict visible to retry after failure on a card without prUrl', async ({
    page,
  }) => {
    const failingAgent = path.join(srv.tempDir, 'resolve-fail-nopr.mjs');
    fs.writeFileSync(
      failingAgent,
      'console.error("conflict markers remain"); setTimeout(() => process.exit(2), 250);\n',
      'utf8',
    );
    const passingAgent = path.join(srv.tempDir, 'resolve-pass-nopr.mjs');
    fs.writeFileSync(
      passingAgent,
      'setTimeout(() => process.exit(0), 250);\n',
      'utf8',
    );

    await configureBoard(srv.baseUrl, {
      repoPath: srv.tempDir,
      agentCommand: `node ${failingAgent}`,
    });

    await createCard(srv.baseUrl, {
      title: 'Retryable No-PR Conflict Card',
      column: 'pr_review',
    });

    await page.goto(srv.baseUrl);
    await page
      .locator('[data-testid="card"]', {
        hasText: 'Retryable No-PR Conflict Card',
      })
      .click();
    const modal = page.locator('[data-testid="modal"]');

    // First attempt fails and leaves card in In Progress without prUrl
    await modal.getByRole('button', { name: 'Resolve Conflict' }).click();
    const banner = modal.locator('[data-testid="modal-feedback-banner"]');
    await expect(banner).toContainText('Conflict resolution failed', {
      timeout: 10_000,
    });
    await expect(banner).toContainText('Exited with code 2');
    await expect(
      modal.locator(
        '[data-testid="modal-header"] [data-testid="card-status-pill"]',
      ),
    ).toHaveText('Error');

    // Resolve Conflict button must stay visible & enabled so user can actually retry!
    const retryBtn = modal.getByRole('button', { name: 'Resolve Conflict' });
    await expect(retryBtn).toBeVisible();
    await expect(retryBtn).toBeEnabled();

    // Fix the agent and retry directly from In Progress
    await configureBoard(srv.baseUrl, {
      repoPath: srv.tempDir,
      agentCommand: `node ${passingAgent}`,
    });
    await retryBtn.click();
    await expect(banner).toContainText('Merge conflicts resolved', {
      timeout: 10_000,
    });
  });

  test('stops an active conflict resolution cleanly via Kill Agent and allows retry', async ({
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
    });

    await page.goto(srv.baseUrl);
    await page
      .locator('[data-testid="card"]', { hasText: 'Killable Conflict Card' })
      .click();
    const modal = page.locator('[data-testid="modal"]');

    await modal.getByRole('button', { name: 'Resolve Conflict' }).click();
    await expect(
      modal.locator(
        '[data-testid="modal-footer"] [data-testid="resolve-conflict-btn"]',
      ),
    ).toHaveText('Resolving Conflicts...');

    await modal.getByRole('button', { name: 'Kill Agent' }).click();

    await expect(
      modal.locator('[data-testid="modal-feedback-banner"]'),
    ).toContainText('Conflict resolution stopped', { timeout: 10_000 });
    await expect(modal.getByRole('button', { name: 'Kill Agent' })).toHaveCount(
      0,
    );
    await expect(
      modal.locator(
        '[data-testid="modal-footer"] [data-testid="resolve-conflict-btn"]',
      ),
    ).toBeVisible();
    await expect(
      modal.locator(
        '[data-testid="modal-footer"] [data-testid="resolve-conflict-btn"]',
      ),
    ).toHaveText('Resolve Conflict');
    await expect(
      modal.locator(
        '[data-testid="modal-footer"] [data-testid="resolve-conflict-btn"]',
      ),
    ).toBeEnabled();
  });

  test('shows pinned error banners for invalid repoPath and empty agentCommand without wedging', async ({
    page,
  }) => {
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
    await page
      .locator('[data-testid="card"]', { hasText: 'Error Feedback Card' })
      .locator('[data-testid="card-title"]')
      .click();
    const modal = page.locator('[data-testid="modal"]');
    const banner = modal.locator('[data-testid="modal-feedback-banner"]');

    // 1) Invalid repoPath -> immediate 400 + pinned error banner
    await modal.getByRole('button', { name: 'Resolve Conflict' }).click();
    await expect(banner).toBeVisible();
    await expect(banner).toContainText('Action failed');
    await expect(banner).toContainText(/invalid or missing local repo path/i);
    await expect(
      modal.locator(
        '[data-testid="modal-header"] [data-testid="card-status-pill"]',
      ),
    ).toHaveText('Error');
    await expect(
      modal.locator(
        '[data-testid="modal-footer"] [data-testid="resolve-conflict-btn"]',
      ),
    ).toBeEnabled();

    // 2) Empty agentCommand -> immediate 400 + pinned error banner (never wedges in running)
    await configureBoard(srv.baseUrl, {
      repoPath: srv.tempDir,
      agentCommand: '   ',
    });
    await modal.getByRole('button', { name: 'Resolve Conflict' }).click();
    await expect(banner).toContainText('Action failed');
    await expect(banner).toContainText(/local agent CLI command is empty/i);
    await expect(
      modal.locator(
        '[data-testid="modal-footer"] [data-testid="resolve-conflict-btn"]',
      ),
    ).toBeEnabled();
  });

  test('reconciles stale persisted running state on server restart so Resolve Conflict works', async ({
    page,
  }) => {
    const quickAgent = path.join(srv.tempDir, 'resolve-after-restart.mjs');
    fs.writeFileSync(
      quickAgent,
      'setTimeout(() => process.exit(0), 300);\n',
      'utf8',
    );

    const restarted = await startTestServer({
      initialState: {
        config: {
          repoPath: srv.tempDir,
          repoPrompt: '',
          agentCommand: `node ${quickAgent}`,
          autoPickDelaySec: 60,
          autoPickupPaused: false,
        },
        cards: [
          {
            id: 'card_stale_1',
            title: 'Stale Running Card',
            description: 'Was running before server restart',
            column: 'pr_review',
            prUrl: 'https://github.com/roylau134/ideas-board/pull/81',
            agentStatus: 'running',
            agentProgress: {
              pid: 999999,
              mode: 'resolve_conflict',
              command: 'agy -p',
              streamFormat: 'stream-json',
              startedAt: '2026-12-28T01:00:00.000Z',
              lastActivityAt: '2026-12-28T01:00:05.000Z',
              lastHeartbeatAt: '2026-12-28T01:00:05.000Z',
              phase: 'running',
              currentActivity: 'Rebasing...',
              eventCount: 1,
              outputBytes: 120,
              recentSteps: [],
            },
            comments: [],
            createdAt: '2026-12-28T01:00:00.000Z',
            updatedAt: '2026-12-28T01:00:05.000Z',
          },
        ],
      },
    });

    try {
      await page.goto(restarted.baseUrl);
      await page
        .locator('[data-testid="card"]', { hasText: 'Stale Running Card' })
        .locator('[data-testid="card-title"]')
        .click();
      const modal = page.locator('[data-testid="modal"]');

      const resolveBtn = modal.getByRole('button', {
        name: 'Resolve Conflict',
      });
      await expect(resolveBtn).toBeVisible();
      await expect(resolveBtn).toBeEnabled();

      await resolveBtn.click();
      await expect(
        modal.locator('[data-testid="modal-feedback-banner"]'),
      ).toContainText('Merge conflicts resolved', { timeout: 10_000 });
    } finally {
      await restarted.close();
    }
  });

  test('allows manual Resolve Conflict while LLM auto-pickup is paused', async ({
    page,
  }) => {
    const mockAgent = path.join(srv.tempDir, 'resolve-paused.mjs');
    fs.writeFileSync(
      mockAgent,
      'setTimeout(() => process.exit(0), 400);\n',
      'utf8',
    );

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
    await expect(
      page.locator('[data-testid="sync-banner-warning"]'),
    ).toContainText('LLM auto-pickup paused');

    await page
      .locator('[data-testid="card"]', {
        hasText: 'Manual Resolve While Paused',
      })
      .click();
    const modal = page.locator('[data-testid="modal"]');
    await modal.getByRole('button', { name: 'Resolve Conflict' }).click();

    await expect(
      modal.locator('[data-testid="modal-feedback-banner"]'),
    ).toContainText('Resolving merge conflicts');
    await expect(
      modal.locator('[data-testid="modal-feedback-banner"]'),
    ).toContainText('Merge conflicts resolved', {
      timeout: 10_000,
    });
  });

  test('keeps modal feedback banner and all footer action buttons visible on narrow viewports', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 768, height: 640 });

    const longAgent = path.join(srv.tempDir, 'resolve-narrow.mjs');
    fs.writeFileSync(longAgent, 'setInterval(() => {}, 1000);\n', 'utf8');

    await configureBoard(srv.baseUrl, {
      repoPath: srv.tempDir,
      agentCommand: `node ${longAgent}`,
    });

    await createCard(srv.baseUrl, {
      title: 'Narrow Viewport Conflict Card',
      column: 'pr_review',
      prUrl: 'https://github.com/roylau134/ideas-board/pull/66',
      comments: Array.from(
        { length: 8 },
        (_, i) => `Comment history entry #${i + 1}\nLine 2`,
      ),
    });

    await page.goto(srv.baseUrl);
    await page
      .locator('[data-testid="card"]', {
        hasText: 'Narrow Viewport Conflict Card',
      })
      .click();
    const modal = page.locator('[data-testid="modal"]');
    await modal.getByRole('button', { name: 'Resolve Conflict' }).click();

    const banner = modal.locator('[data-testid="modal-feedback-banner"]');
    await expect(banner).toBeVisible();

    const footerButtons = [
      modal.getByRole('button', { name: 'Delete' }),
      modal.getByRole('button', { name: 'Kill Agent' }),
      modal.locator(
        '[data-testid="modal-footer"] [data-testid="resolve-conflict-btn"]',
      ),
      modal.getByRole('button', { name: 'Run Agent Now' }),
    ];

    const modalBox = await modal.boundingBox();
    expect(modalBox).not.toBeNull();

    for (const btn of footerButtons) {
      await expect(btn).toBeVisible();
      const box = await btn.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(modalBox!.x - 1);
      expect(box!.x + box!.width).toBeLessThanOrEqual(
        modalBox!.x + modalBox!.width + 1,
      );
      expect(box!.y + box!.height).toBeLessThanOrEqual(640);
    }

    await modal.getByRole('button', { name: 'Kill Agent' }).click();
    await expect(banner).toContainText('Conflict resolution stopped', {
      timeout: 10_000,
    });
  });
});
