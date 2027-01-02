import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

import { expect, test } from '@playwright/test';

interface TestServer {
  baseUrl: string;
  tempDir: string;
  repoAlphaDir: string;
  repoBetaDir: string;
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
      // retry until ready
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Ideas Board server did not become ready at ${baseUrl}`);
}

async function startTestServer(): Promise<TestServer> {
  const tempDir = fs.mkdtempSync(
    path.join(os.tmpdir(), 'ideas-board-multi-repo-e2e-'),
  );
  const repoAlphaDir = path.join(tempDir, 'frontend-app');
  const repoBetaDir = path.join(tempDir, 'backend-api');
  fs.mkdirSync(repoAlphaDir, { recursive: true });
  fs.mkdirSync(repoBetaDir, { recursive: true });

  const dataFile = path.join(tempDir, 'state.json');
  fs.writeFileSync(
    dataFile,
    JSON.stringify(
      {
        config: {
          repoPath: repoAlphaDir,
          repoPrompt: 'Frontend conventions',
          agentCommand: 'agy chat',
          autoPickDelaySec: 5,
          autoPickupPaused: true,
          maxConcurrentCards: 2,
          requirePlanApproval: true,
        },
        cards: [],
        nextCardNumber: 1,
      },
      null,
      2,
    ),
    'utf8',
  );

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
    repoAlphaDir,
    repoBetaDir,
    async close() {
      if (!child.killed) child.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 150));
      fs.rmSync(tempDir, { recursive: true, force: true });
    },
  };
}

test('configure multiple repos, create & filter cards by repo, and reassign card repo', async ({
  page,
}) => {
  const server = await startTestServer();
  try {
    await page.goto(server.baseUrl);
    await expect(
      page.getByRole('heading', { name: 'Ideas Board' }),
    ).toBeVisible();

    // Open Repo Settings and add a second repository.
    await page.getByRole('button', { name: 'Repo Settings' }).click();
    await expect(
      page.getByRole('tab', { name: 'Repositories (1)' }),
    ).toBeVisible();

    await page.getByRole('button', { name: 'Add Repository' }).click();
    await expect(
      page.getByRole('tab', { name: 'Repositories (2)' }),
    ).toBeVisible();

    await page.locator('#settings-repo-name-1').fill('Backend API');
    await page.locator('#settings-repo-path-1').fill(server.repoBetaDir);
    await page.locator('#settings-repo-prompt-1').fill('Backend API rules');

    await page.getByRole('button', { name: 'Save Settings' }).click();

    // Reload to verify persistence.
    await page.reload();
    const repoFilter = page.getByLabel('Filter by repository');
    await expect(repoFilter).toBeVisible();
    await expect(repoFilter).toHaveValue('all');

    // Create a card for the default repo (frontend-app).
    await page.getByRole('button', { name: 'New Card', exact: true }).click();
    await page.locator('#new-card-title').fill('Build navbar');
    await page.getByRole('button', { name: 'Create Card' }).click();
    await expect(page.locator('#new-card-title')).toHaveCount(0);

    // Create a card for the second repo (Backend API).
    await page.getByRole('button', { name: 'New Card', exact: true }).click();
    await page.locator('#new-card-title').fill('Add health endpoint');
    await page.locator('#new-card-repo').selectOption({ label: 'Backend API' });
    await page.getByRole('button', { name: 'Create Card' }).click();

    // Both cards should be visible with their repo badges and distinct auto-assigned colors.
    const alphaWrap = page.locator('[data-testid="card-repo-accent-wrap"]', {
      hasText: 'Build navbar',
    });
    const betaWrap = page.locator('[data-testid="card-repo-accent-wrap"]', {
      hasText: 'Add health endpoint',
    });
    await expect(alphaWrap).toBeVisible();
    await expect(
      alphaWrap.locator('[data-testid="card-repo-badge"]'),
    ).toHaveText('frontend-app');
    await expect(betaWrap).toBeVisible();
    await expect(
      betaWrap.locator('[data-testid="card-repo-badge"]'),
    ).toHaveText('Backend API');

    const alphaAutoColor = await alphaWrap.getAttribute('data-repo-color');
    const betaAutoColor = await betaWrap.getAttribute('data-repo-color');
    expect(alphaAutoColor).toBeTruthy();
    expect(betaAutoColor).toBeTruthy();
    expect(alphaAutoColor).not.toBe(betaAutoColor);

    // Override Backend API's color in Repo Settings to "rose" and verify persistence across reload.
    await page.getByRole('button', { name: 'Repo Settings' }).click();
    await page
      .getByRole('button', { name: 'Expand repository Backend API' })
      .click();
    const backendColorGroup = page.getByRole('group', {
      name: 'Color for Backend API',
    });
    await backendColorGroup.locator('[data-color-preset="rose"]').click();
    await expect(
      backendColorGroup.locator('[data-color-preset="rose"]'),
    ).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Save Settings' }).click();

    await expect(betaWrap).toHaveAttribute('data-repo-color', 'rose');

    await page.reload();
    await expect(
      page.locator('[data-testid="card-repo-accent-wrap"]', {
        hasText: 'Add health endpoint',
      }),
    ).toHaveAttribute('data-repo-color', 'rose');

    // Reset Backend API back to Auto and verify deterministic color is restored.
    await page.getByRole('button', { name: 'Repo Settings' }).click();
    await page
      .getByRole('button', { name: 'Expand repository Backend API' })
      .click();
    const reloadedGroup = page.getByRole('group', {
      name: 'Color for Backend API',
    });
    await reloadedGroup.getByRole('button', { name: 'Auto' }).click();
    await expect(
      reloadedGroup.getByRole('button', { name: 'Auto' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Save Settings' }).click();

    await expect(
      page.locator('[data-testid="card-repo-accent-wrap"]', {
        hasText: 'Add health endpoint',
      }),
    ).toHaveAttribute('data-repo-color', betaAutoColor!);

    // Filter board to Backend API only.
    await repoFilter.selectOption({ label: 'Backend API' });
    await expect(
      page.locator('[data-testid="card"]', { hasText: 'Add health endpoint' }),
    ).toBeVisible();
    await expect(
      page.locator('[data-testid="card"]', { hasText: 'Build navbar' }),
    ).toHaveCount(0);

    // Switch back to All Repos and reassign "Build navbar" to Backend API in CardModal.
    await repoFilter.selectOption('all');
    await page
      .locator('[data-testid="card"]', { hasText: 'Build navbar' })
      .click();
    await page
      .locator('#card-detail-repo')
      .selectOption({ label: 'Backend API' });
    await page.getByRole('button', { name: 'Close card modal' }).click();

    await expect(
      page
        .locator('[data-testid="card"]', { hasText: 'Build navbar' })
        .locator('[data-testid="card-repo-badge"]'),
    ).toHaveText('Backend API');
  } finally {
    await server.close();
  }
});
