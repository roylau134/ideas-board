import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { expect, test } from '@playwright/test';

import { startIsolatedE2eServer } from './helpers.js';

interface TestServer {
  baseUrl: string;
  tempDir: string;
  repoAlphaDir: string;
  repoBetaDir: string;
  close: () => Promise<void>;
}

const startTestServer = async (): Promise<TestServer> => {
  const reposRoot = fs.mkdtempSync(
    path.join(os.tmpdir(), 'ideas-board-multi-repo-dirs-'),
  );
  const repoAlphaDir = path.join(reposRoot, 'frontend-app');
  const repoBetaDir = path.join(reposRoot, 'backend-api');
  fs.mkdirSync(repoAlphaDir, { recursive: true });
  fs.mkdirSync(repoBetaDir, { recursive: true });

  try {
    const server = await startIsolatedE2eServer({
      prefix: 'ideas-board-multi-repo-e2e-',
      initGitRepo: false,
      mockGh: false,
      initialState: {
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
    });
    return {
      baseUrl: server.baseUrl,
      tempDir: server.tempDir,
      repoAlphaDir,
      repoBetaDir,
      async close() {
        await server.close();
        fs.rmSync(reposRoot, { recursive: true, force: true });
      },
    };
  } catch (err) {
    fs.rmSync(reposRoot, { recursive: true, force: true });
    throw err;
  }
};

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
