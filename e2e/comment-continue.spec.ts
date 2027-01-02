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
      // retry until server is listening
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Ideas Board server did not become ready at ${baseUrl}`);
}

async function startTestServer(): Promise<TestServer> {
  const tempDir = fs.mkdtempSync(
    path.join(os.tmpdir(), 'ideas-board-comment-continue-e2e-'),
  );
  const dataFile = path.join(tempDir, 'state.json');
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
      if (!child.killed) child.kill('SIGTERM');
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
  config: { repoPath: string; agentCommand: string; autoPickDelaySec?: number },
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
      description: '',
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

test.describe('Post-Comment Continue with comment Web UI', () => {
  let srv!: TestServer;

  test.beforeEach(async () => {
    srv = await startTestServer();
  });

  test.afterEach(async () => {
    await srv?.close();
  });

  test('shows Continue with comment only after directly leaving a comment, supports dismiss, and triggers LLM continue run', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    const promptFile = path.join(srv.tempDir, 'captured-continue-prompt.txt');
    const mockAgent = path.join(srv.tempDir, 'continue-agent.mjs');
    fs.writeFileSync(
      mockAgent,
      [
        `import fs from 'node:fs';`,
        `fs.writeFileSync(${JSON.stringify(promptFile)}, process.argv.at(-1) ?? '', 'utf8');`,
        `console.log(JSON.stringify({ type: 'init', model: 'Test Model' }));`,
        `setTimeout(() => {`,
        `  console.log(JSON.stringify({ type: 'tool_use', tool_name: 'edit_file', parameters: { Path: 'src/app/components/CardCommentsSection.tsx' } }));`,
        `}, 200);`,
        `setTimeout(() => {`,
        `  console.log(JSON.stringify({ type: 'result', status: 'success', result: 'Applied comment feedback' }));`,
        `  process.exit(0);`,
        `}, 800);`,
      ].join('\n'),
      'utf8',
    );

    await configureBoard(srv.baseUrl, {
      repoPath: srv.tempDir,
      agentCommand: `node ${mockAgent}`,
    });

    await createCard(srv.baseUrl, {
      title: 'Post-comment action card',
      column: 'pr_review',
      prUrl: 'https://github.com/roylau134/ideas-board/pull/14',
      comments: ['Pre-existing comment from before modal opened'],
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

    await prReviewCol
      .locator('[data-testid="card"]', { hasText: 'Post-comment action card' })
      .click();
    const modal = page.locator('[data-testid="modal"]');
    await expect(modal).toBeVisible();

    // Must NOT appear for pre-existing comments when opening the card
    const continueBar = modal.locator('[data-testid="comment-continue-bar"]');
    await expect(continueBar).toHaveCount(0);

    // Leave a direct comment -> bar appears right below the comment form
    const commentInput = modal.getByPlaceholder(
      'Leave a comment or feedback for the AI...',
    );
    await commentInput.fill('First direct comment to dismiss');
    await modal.getByRole('button', { name: 'Send' }).click();

    await expect(continueBar).toBeVisible();
    await expect(
      modal.getByRole('button', { name: 'Continue with comment' }),
    ).toBeVisible();

    // Dismissing hides the bar
    await modal
      .getByRole('button', { name: 'Dismiss continue prompt' })
      .click();
    await expect(continueBar).toHaveCount(0);

    // Leave another direct comment -> bar reappears; clicking Continue with comment triggers agent
    await commentInput.fill('Please add keyboard shortcuts and re-run tests');
    await modal.getByRole('button', { name: 'Send' }).click();
    await expect(continueBar).toBeVisible();

    const continueResPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/continue') && res.request().method() === 'POST',
    );
    await modal.getByRole('button', { name: 'Continue with comment' }).click();
    const continueRes = await continueResPromise;
    expect(continueRes.status()).toBe(202);

    // Continue bar hides immediately and live progress runs in In Progress
    await expect(continueBar).toHaveCount(0);
    await expect(
      modal.locator(
        '[data-testid="modal-header"] [data-testid="card-status-pill"]',
      ),
    ).toHaveText('Continuing');
    await expect(modal.locator('[data-testid="progress-panel"]')).toContainText(
      'Continuing from Comment',
    );
    await expect(
      inProgressCol.locator('[data-testid="card"]', {
        hasText: 'Post-comment action card',
      }),
    ).toBeVisible();

    // Completion moves back to PR Review and keeps continue bar hidden
    await expect(
      prReviewCol.locator('[data-testid="card"]', {
        hasText: 'Post-comment action card',
      }),
    ).toBeVisible({
      timeout: 10_000,
    });
    await expect(modal.locator('[data-testid="comments-list"]')).toContainText(
      'Continued work from comment (exit 0)',
    );
    await expect(continueBar).toHaveCount(0);

    // Verify captured prompt highlights the exact direct user comment
    const capturedPrompt = fs.readFileSync(promptFile, 'utf8');
    expect(capturedPrompt).toContain(
      'User Comment to Continue From:\nPlease add keyboard shortcuts and re-run tests',
    );
    expect(capturedPrompt).toContain(
      'PR URL: https://github.com/roylau134/ideas-board/pull/14',
    );
    expect(pageErrors).toEqual([]);
  });

  test('does not show Continue with comment on cancelled cards or while an agent is already running', async ({
    page,
  }) => {
    const longAgent = path.join(srv.tempDir, 'continue-long.mjs');
    fs.writeFileSync(longAgent, 'setInterval(() => {}, 1000);\n', 'utf8');

    await configureBoard(srv.baseUrl, {
      repoPath: srv.tempDir,
      agentCommand: `node ${longAgent}`,
    });

    await createCard(srv.baseUrl, {
      title: 'Cancelled Comment Card',
      column: 'cancelled',
    });
    await createCard(srv.baseUrl, {
      title: 'Running Comment Card',
      column: 'pr_review',
    });

    await page.goto(srv.baseUrl);
    await expect(
      page.locator('[data-testid="connection-badge"]', { hasText: 'Live' }),
    ).toBeVisible();

    // 1) Cancelled card: submitting a comment does NOT show Continue with comment
    await page
      .locator('[data-testid="card"]', { hasText: 'Cancelled Comment Card' })
      .click();
    const modal = page.locator('[data-testid="modal"]');
    await modal
      .getByPlaceholder('Leave a comment or feedback for the AI...')
      .fill('Note on cancelled task');
    await modal.getByRole('button', { name: 'Send' }).click();
    await expect(modal.locator('[data-testid="comments-list"]')).toContainText(
      'Note on cancelled task',
    );
    await expect(
      modal.locator('[data-testid="comment-continue-bar"]'),
    ).toHaveCount(0);
    await modal.getByRole('button', { name: 'Close card modal' }).click();

    // 2) Running card: submitting a comment while running does NOT show Continue with comment
    await page
      .locator('[data-testid="card"]', { hasText: 'Running Comment Card' })
      .click();
    await modal.getByRole('button', { name: 'Run Agent Now' }).click();
    await expect(
      modal.getByRole('button', { name: 'Kill Agent' }),
    ).toBeVisible();

    await modal
      .getByPlaceholder('Leave a comment or feedback for the AI...')
      .fill('Comment while running');
    await modal.getByRole('button', { name: 'Send' }).click();
    await expect(modal.locator('[data-testid="comments-list"]')).toContainText(
      'Comment while running',
    );
    await expect(
      modal.locator('[data-testid="comment-continue-bar"]'),
    ).toHaveCount(0);

    await modal.getByRole('button', { name: 'Kill Agent' }).click();
    await expect(modal.getByRole('button', { name: 'Kill Agent' })).toHaveCount(
      0,
    );
  });
});
