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

const getFreePort = (): Promise<number> => {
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
};

const waitForServer = async (baseUrl: string): Promise<void> => {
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
};

const startTestServer = async (options?: {
  initialState?: Record<string, unknown>;
}): Promise<TestServer> => {
  const tempDir = fs.mkdtempSync(
    path.join(os.tmpdir(), 'ideas-board-credit-e2e-'),
  );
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
};

test.describe('Out-of-credit handling & Continue button (Playwright E2E)', () => {
  let srv: TestServer;

  test.beforeEach(async () => {
    srv = await startTestServer();
  });

  test.afterEach(async () => {
    await srv.close();
  });

  test('shows Out of credit status, alert banner, and Continue button instead of Retry, and resumes cleanly', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    const quotaAgent = path.join(srv.tempDir, 'quota-agent.mjs');
    fs.writeFileSync(
      quotaAgent,
      [
        `console.error('error: Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 3h34m52s.');`,
        `console.error('AGY_ERROR: {"short_error":"RESOURCE_EXHAUSTED (code 429): Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 3h34m52s.","status":"RESOURCE_EXHAUSTED","error_code":429,"code_kind":"http","retryable":true}');`,
        `setTimeout(() => process.exit(3), 150);`,
      ].join('\n'),
      'utf8',
    );

    const promptFile = path.join(srv.tempDir, 'continue-prompt.txt');
    const continueAgent = path.join(srv.tempDir, 'continue-agent.mjs');
    fs.writeFileSync(
      continueAgent,
      [
        `import fs from 'node:fs';`,
        `fs.writeFileSync(${JSON.stringify(promptFile)}, process.argv.at(-1) ?? '', 'utf8');`,
        `console.log('Resuming work from previous checkpoint...');`,
        `setTimeout(() => {`,
        `  console.log('PR_URL: https://github.com/roylau134/ideas-board/pull/777');`,
        `  process.exit(0);`,
        `}, 200);`,
      ].join('\n'),
      'utf8',
    );

    await fetch(`${srv.baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoPath: srv.tempDir,
        agentCommand: `node ${quotaAgent}`,
        autoPickDelaySec: 60,
        autoPickupPaused: true,
        requirePlanApproval: false,
      }),
    });

    await fetch(`${srv.baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Quota-limited feature',
        description: 'Should pause cleanly and show Continue',
        column: 'todo',
      }),
    });

    await page.goto(srv.baseUrl);
    await expect(
      page.locator('[data-testid="connection-badge"]', { hasText: 'Live' }),
    ).toBeVisible();

    const columnByTitle = (title: string) =>
      page.locator('section[data-testid="column"]').filter({
        has: page.locator('[data-testid="column-title"]', { hasText: title }),
      });

    const todoCol = columnByTitle('TODO');
    const inProgressCol = columnByTitle('In Progress');
    const prReviewCol = columnByTitle('PR Review');

    // Start run from modal -> hits quota error
    await todoCol
      .locator('[data-testid="card"]', { hasText: 'Quota-limited feature' })
      .click();
    const modal = page.locator('[data-testid="modal"]');
    await modal.getByRole('button', { name: 'Run Agent Now' }).click();

    // Wait for out_of_credit UI state inside modal
    await expect(
      modal.locator(
        '[data-testid="modal-header"] [data-testid="card-status-pill"]',
      ),
    ).toHaveText('Out of credit', {
      timeout: 10_000,
    });
    await expect(modal.locator('[data-testid="credit-alert"]')).toBeVisible();
    await expect(modal.locator('[data-testid="credit-alert"]')).toContainText(
      'Out of credit',
    );
    await expect(modal.locator('[data-testid="credit-alert"]')).toContainText(
      'Resets in 3h34m52s.',
    );
    await expect(modal.locator('[data-testid="progress-panel"]')).toContainText(
      'Out of credit',
    );

    // Primary button must be Continue (not Retry)
    const continueBtn = modal.getByRole('button', { name: 'Continue' });
    await expect(continueBtn).toBeVisible();
    await expect(continueBtn).toBeEnabled();
    await expect(continueBtn).toHaveAttribute('data-variant', 'continue');
    await expect(modal.getByRole('button', { name: 'Retry' })).toHaveCount(0);

    // Board card in In Progress also shows Out of credit pill
    const boardCard = inProgressCol.locator('[data-testid="card"]', {
      hasText: 'Quota-limited feature',
    });
    await expect(boardCard).toBeVisible();
    await expect(
      boardCard.locator('[data-testid="card-status-pill"]'),
    ).toHaveText('Out of credit');

    // Switch to working agent and click Continue
    await fetch(`${srv.baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoPath: srv.tempDir,
        agentCommand: `node ${continueAgent}`,
        autoPickDelaySec: 60,
        autoPickupPaused: true,
        requirePlanApproval: false,
      }),
    });

    const continueRespPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/continue') && res.request().method() === 'POST',
    );
    await continueBtn.click();
    const continueResp = await continueRespPromise;
    expect(continueResp.status()).toBe(202);

    // Credit alert disappears and card finishes into PR Review
    await expect(modal.locator('[data-testid="credit-alert"]')).toHaveCount(0, {
      timeout: 10_000,
    });
    await expect(
      prReviewCol.locator('[data-testid="card"]', {
        hasText: 'Quota-limited feature',
      }),
    ).toBeVisible({
      timeout: 10_000,
    });
    await expect(modal.locator('[data-testid="comments-list"]')).toContainText(
      'Continuing task',
    );
    await expect(
      modal.getByRole('button', { name: 'Run Agent Now' }),
    ).toBeVisible();

    const capturedPrompt = fs.readFileSync(promptFile, 'utf8');
    expect(capturedPrompt).toContain('ran out of credit/quota');
    expect(capturedPrompt).toContain(
      'continue from where the previous run stopped',
    );
    expect(pageErrors).toEqual([]);
  });

  test('shows Retry (not Continue) on generic errors and supports legacy error cards with quota logs', async ({
    page,
  }) => {
    const genericErrAgent = path.join(srv.tempDir, 'generic-err.mjs');
    fs.writeFileSync(
      genericErrAgent,
      'console.error("SyntaxError: unexpected token"); setTimeout(() => process.exit(2), 150);\n',
      'utf8',
    );

    const seeded = await startTestServer({
      initialState: {
        config: {
          repoPath: srv.tempDir,
          repoPrompt: '',
          agentCommand: `node ${genericErrAgent}`,
          autoPickDelaySec: 60,
          autoPickupPaused: true,
        },
        cards: [
          {
            id: 'card_legacy_quota',
            title: 'Legacy Quota Error Card',
            description: 'Saved before out_of_credit status existed',
            column: 'in_progress',
            agentStatus: 'error',
            comments: [
              {
                id: 'cmt_1',
                author: 'agent',
                text: '🤖 Starting task...\nerror: 5-hour third-party usage limit reached. Resets in 4h57m30s.\nAGY_ERROR: {"short_error":"RESOURCE_EXHAUSTED (code 429): 5-hour third-party usage limit reached. Resets in 4h57m30s.","status":"RESOURCE_EXHAUSTED","error_code":429}',
                createdAt: '2026-12-28T08:42:07.343Z',
              },
              {
                id: 'cmt_2',
                author: 'agent',
                text: '⚠️ Agent exited with code 3 after 1m 09s. Review the output above and retry.',
                createdAt: '2026-12-28T08:43:17.084Z',
              },
            ],
            createdAt: '2026-12-28T08:40:00.000Z',
            updatedAt: '2026-12-28T08:43:17.084Z',
          },
          {
            id: 'card_generic_err',
            title: 'Regular Error Card',
            description: 'Should show Retry',
            column: 'todo',
            agentStatus: 'idle',
            comments: [],
            createdAt: '2026-12-28T08:40:00.000Z',
            updatedAt: '2026-12-28T08:40:00.000Z',
          },
        ],
      },
    });

    try {
      await page.goto(seeded.baseUrl);

      // 1) Legacy quota-exhausted error card renders Out of credit + Continue
      const legacyCard = page.locator('[data-testid="card"]', {
        hasText: 'Legacy Quota Error Card',
      });
      await expect(
        legacyCard.locator('[data-testid="card-status-pill"]'),
      ).toHaveText('Out of credit');
      await legacyCard.click();

      const modal = page.locator('[data-testid="modal"]');
      await expect(
        modal.locator(
          '[data-testid="modal-header"] [data-testid="card-status-pill"]',
        ),
      ).toHaveText('Out of credit');
      await expect(modal.locator('[data-testid="credit-alert"]')).toContainText(
        'Resets in 4h57m30s.',
      );
      await expect(
        modal.getByRole('button', { name: 'Continue' }),
      ).toBeVisible();
      await expect(modal.getByRole('button', { name: 'Retry' })).toHaveCount(0);
      await modal.getByRole('button', { name: 'Close card modal' }).click();

      // 2) Generic error card renders Error + Retry (not Continue)
      await page
        .locator('[data-testid="card"]', { hasText: 'Regular Error Card' })
        .click();
      await modal.getByRole('button', { name: 'Run Agent Now' }).click();

      await expect(
        modal.locator(
          '[data-testid="modal-header"] [data-testid="card-status-pill"]',
        ),
      ).toHaveText('Error', {
        timeout: 10_000,
      });
      await expect(modal.locator('[data-testid="credit-alert"]')).toHaveCount(
        0,
      );
      await expect(modal.getByRole('button', { name: 'Retry' })).toBeVisible();
      await expect(modal.getByRole('button', { name: 'Continue' })).toHaveCount(
        0,
      );

      const retryRespPromise = page.waitForResponse(
        (res) =>
          res.url().includes('/run') && res.request().method() === 'POST',
      );
      await modal.getByRole('button', { name: 'Retry' }).click();
      const retryResp = await retryRespPromise;
      expect(retryResp.status()).toBe(202);
    } finally {
      await seeded.close();
    }
  });
});
