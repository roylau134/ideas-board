import type { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { expect, test } from '@playwright/test';

import {
  getFreePort,
  startTestServer,
  stopChildGracefully,
} from '../src/server/test-helpers';

test.describe('Settings modal tabs and collapsible repositories (Playwright E2E)', () => {
  let serverProc: ChildProcess | undefined;
  let baseUrl = '';
  let tempDir = '';

  test.beforeEach(async () => {
    tempDir = fs.mkdtempSync(
      path.join(os.tmpdir(), 'ideas-board-settings-tabs-e2e-'),
    );
    const dataFile = path.join(tempDir, 'state.json');

    fs.writeFileSync(
      dataFile,
      JSON.stringify(
        {
          config: {
            repoPath: tempDir,
            repoPrompt: 'Initial prompt',
            agentCommand: 'agy -p',
            autoPickDelaySec: 10,
            autoPickupPaused: false,
            maxConcurrentCards: 2,
            cardKeyPrefix: 'IDEA',
          },
          cards: [],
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

  test('switches tabs, preserves unsaved edits across tabs, saves atomically, and collapses multi-repo items', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto(baseUrl);

    await page.getByRole('button', { name: 'Repo Settings' }).click();
    const modal = page.locator('[data-testid="modal"]');
    await expect(modal).toBeVisible();

    const reposTab = modal.getByRole('tab', { name: 'Repositories (1)' });
    const agentTab = modal.getByRole('tab', { name: 'Agent & CLI' });
    const workflowTab = modal.getByRole('tab', { name: 'Workflow & Board' });

    // Default tab is Repositories with count badge
    await expect(reposTab).toHaveAttribute('aria-selected', 'true');
    await expect(modal.locator('#settings-repo-path-0')).toBeVisible();
    await expect(modal.locator('#settings-agent-command')).toBeHidden();
    await expect(modal.locator('#settings-max-concurrent')).toBeHidden();

    // Add a second repository -> badge updates to (2) and items become collapsible
    await modal.getByRole('button', { name: 'Add Repository' }).click();
    await expect(
      modal.getByRole('tab', { name: 'Repositories (2)' }),
    ).toBeVisible();
    await modal.locator('#settings-repo-name-1').fill('Frontend App');
    await modal.locator('#settings-repo-path-1').fill('/tmp/frontend-app');

    // Collapse the second repository and verify its inputs hide
    const secondRepoToggle = modal.getByRole('button', {
      name: /Collapse repository Frontend App/i,
    });
    await expect(secondRepoToggle).toHaveAttribute('aria-expanded', 'true');
    await secondRepoToggle.click();
    await expect(
      modal.getByRole('button', { name: /Expand repository Frontend App/i }),
    ).toHaveAttribute('aria-expanded', 'false');
    await expect(modal.locator('#settings-repo-name-1')).toBeHidden();

    const screenshotDir = process.env.SETTINGS_TABS_SCREENSHOT_DIR;
    if (screenshotDir) {
      await modal.screenshot({
        path: path.join(screenshotDir, 'settings-repositories-tab.png'),
      });
    }

    // Expand it back
    await modal
      .getByRole('button', { name: /Expand repository Frontend App/i })
      .click();
    await expect(modal.locator('#settings-repo-name-1')).toHaveValue(
      'Frontend App',
    );

    // Switch to Agent & CLI tab and edit command
    await agentTab.click();
    await expect(agentTab).toHaveAttribute('aria-selected', 'true');
    await expect(modal.locator('#settings-agent-command')).toBeVisible();
    await expect(modal.locator('#settings-repo-path-0')).toBeHidden();
    await modal.locator('#settings-agent-command').fill('agy --sandbox -p');
    if (screenshotDir) {
      await modal.screenshot({
        path: path.join(screenshotDir, 'settings-agent-tab.png'),
      });
    }

    // Switch to Workflow & Board tab and edit prefix + concurrency + pause
    await workflowTab.click();
    await expect(workflowTab).toHaveAttribute('aria-selected', 'true');
    await expect(modal.locator('#settings-card-key-prefix')).toBeVisible();
    await modal.locator('#settings-card-key-prefix').fill('TEAM');
    await modal.locator('#settings-max-concurrent').fill('3');
    await modal.locator('#settings-pause-pickup').check();
    if (screenshotDir) {
      await modal.screenshot({
        path: path.join(screenshotDir, 'settings-workflow-tab.png'),
      });
    }

    // Switch back to Agent & CLI and verify unsaved edit persisted
    await agentTab.click();
    await expect(modal.locator('#settings-agent-command')).toHaveValue(
      'agy --sandbox -p',
    );

    // Save Settings atomically across all tabs
    await modal.getByRole('button', { name: 'Save Settings' }).click();
    await expect(modal).toHaveCount(0);

    // Reload and verify all edits persisted across every tab
    await page.reload();
    await page.getByRole('button', { name: 'Repo Settings' }).click();
    await expect(
      modal.getByRole('tab', { name: 'Repositories (2)' }),
    ).toBeVisible();

    await modal.getByRole('tab', { name: 'Agent & CLI' }).click();
    await expect(modal.locator('#settings-agent-command')).toHaveValue(
      'agy --sandbox -p',
    );

    await modal.getByRole('tab', { name: 'Workflow & Board' }).click();
    await expect(modal.locator('#settings-card-key-prefix')).toHaveValue(
      'TEAM',
    );
    await expect(modal.locator('#settings-max-concurrent')).toHaveValue('3');
    await expect(modal.locator('#settings-pause-pickup')).toBeChecked();
  });
});
