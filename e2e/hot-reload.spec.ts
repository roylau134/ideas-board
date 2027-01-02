import fs from 'node:fs';
import path from 'node:path';

import { expect, test } from '@playwright/test';
import { createServer as createViteServer } from 'vite';

import { startIsolatedE2eServer } from './helpers.js';

interface ReloadableServer {
  port: number;
  baseUrl: string;
  tempDir: string;
  dataFile: string;
  reload: () => Promise<void>;
  close: () => Promise<void>;
}

const startReloadableServer = async (): Promise<ReloadableServer> => {
  const server = await startIsolatedE2eServer({
    prefix: 'ideas-board-hotreload-e2e-',
    initGitRepo: false,
    mockGh: false,
  });
  return {
    port: server.port,
    baseUrl: server.baseUrl,
    tempDir: server.tempDir,
    dataFile: server.dataFile,
    reload: () => server.restart(),
    close: () => server.close(),
  };
};

test.describe('Server Hot Reload Agent Recovery Web UI', () => {
  let srv!: ReloadableServer;

  test.beforeEach(async () => {
    srv = await startReloadableServer();
  });

  test.afterEach(async () => {
    await srv?.close();
  });

  test('reconnects UI after server hot reload, shows reattached running agent, streams remaining progress, and finishes to PR Review', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    const gateFile = path.join(srv.tempDir, 'release-agent.txt');
    const mockAgent = path.join(srv.tempDir, 'hot-reload-ui-agent.mjs');
    fs.writeFileSync(
      mockAgent,
      [
        `import fs from 'node:fs';`,
        `console.log(JSON.stringify({ type: 'init', model: 'UI Reload Model' }));`,
        `console.log(JSON.stringify({ type: 'tool_use', tool_name: 'read_file', parameters: { Path: 'src/server/server.ts' } }));`,
        `const timer = setInterval(() => {`,
        `  if (fs.existsSync(${JSON.stringify(gateFile)})) {`,
        `    clearInterval(timer);`,
        `    console.log(JSON.stringify({ type: 'tool_use', tool_name: 'run_command', parameters: { CommandLine: 'npm run test:all' } }));`,
        `    setTimeout(() => {`,
        `      console.log(JSON.stringify({ type: 'result', status: 'success', result: 'All tests pass\\nPR_URL: https://github.com/roylau134/ideas-board/pull/404' }));`,
        `      process.exit(0);`,
        `    }, 120);`,
        `  }`,
        `}, 30);`,
      ].join('\n'),
      'utf8',
    );

    await fetch(`${srv.baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoPath: srv.tempDir,
        agentCommand: `node ${mockAgent}`,
        autoPickDelaySec: 60,
        autoPickupPaused: true,
        requirePlanApproval: false,
      }),
    });

    await fetch(`${srv.baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Hot Reload Live Card',
        description: 'Should keep running across server hot reload',
        column: 'todo',
      }),
    });

    await page.goto(srv.baseUrl);
    await expect(
      page.locator('[data-testid="connection-badge"]', { hasText: 'Live' }),
    ).toBeVisible();

    const inProgressCol = page.locator('[data-testid="column"]', {
      has: page.locator('[data-testid="column-title"]', {
        hasText: 'In Progress',
      }),
    });
    const prReviewCol = page.locator('[data-testid="column"]', {
      has: page.locator('[data-testid="column-title"]', {
        hasText: 'PR Review',
      }),
    });

    // Open card modal and start the agent manually.
    await page
      .locator('[data-testid="card"]', { hasText: 'Hot Reload Live Card' })
      .click();
    const modal = page.locator('[data-testid="modal"]');
    await expect(modal).toBeVisible();
    await modal.getByRole('button', { name: 'Run Agent Now' }).click();

    // Confirm live progress before server reload.
    await expect(
      modal.locator(
        '[data-testid="modal-header"] [data-testid="card-status-pill"]',
      ),
    ).toHaveText('Running');
    await expect(modal.locator('[data-testid="progress-panel"]')).toContainText(
      'server/server.ts',
    );
    await expect(
      inProgressCol.locator('[data-testid="card"]', {
        hasText: 'Hot Reload Live Card',
      }),
    ).toBeVisible();

    // Hot-reload the server process without refreshing the browser page.
    await srv.reload();

    // Browser automatically reconnects WebSocket and receives reattached running state.
    await expect(
      page.locator('[data-testid="connection-badge"]', { hasText: 'Live' }),
    ).toBeVisible({ timeout: 8_000 });
    await expect(
      modal.locator(
        '[data-testid="modal-header"] [data-testid="card-status-pill"]',
      ),
    ).toHaveText('Running');
    await expect(modal.locator('[data-testid="progress-panel"]')).toContainText(
      'reattached',
    );
    await expect(modal.locator('[data-testid="progress-panel"]')).toContainText(
      'Reattached after server reload',
    );
    await expect(
      modal.getByRole('button', { name: 'Kill Agent' }),
    ).toBeVisible();

    // Release the detached agent so it emits post-reload step + PR_URL and completes.
    fs.writeFileSync(gateFile, 'continue', 'utf8');

    await expect(modal.locator('[data-testid="progress-panel"]')).toContainText(
      'npm run test:all',
      {
        timeout: 8_000,
      },
    );
    await expect(
      prReviewCol.locator('[data-testid="card"]', {
        hasText: 'Hot Reload Live Card',
      }),
    ).toBeVisible({
      timeout: 8_000,
    });
    await expect(modal.locator('[data-testid="pr-link"]')).toContainText(
      'https://github.com/roylau134/ideas-board/pull/404',
    );
    await expect(modal.getByRole('button', { name: 'Kill Agent' })).toHaveCount(
      0,
    );
    expect(pageErrors).toEqual([]);
  });

  test('allows killing a reattached running agent from the UI after server hot reload', async ({
    page,
  }) => {
    const longAgent = path.join(srv.tempDir, 'hot-reload-kill-agent.mjs');
    fs.writeFileSync(
      longAgent,
      `console.log('LONG_RUNNING_BEFORE_RELOAD'); setInterval(() => {}, 1000);\n`,
      'utf8',
    );

    await fetch(`${srv.baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoPath: srv.tempDir,
        agentCommand: `node ${longAgent}`,
        autoPickDelaySec: 60,
        autoPickupPaused: true,
        requirePlanApproval: false,
      }),
    });

    await fetch(`${srv.baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Killable Reattached Card',
        column: 'todo',
      }),
    });

    await page.goto(srv.baseUrl);
    await page
      .locator('[data-testid="card"]', { hasText: 'Killable Reattached Card' })
      .click();
    const modal = page.locator('[data-testid="modal"]');
    await modal.getByRole('button', { name: 'Run Agent Now' }).click();
    await expect(modal.locator('[data-testid="comments-list"]')).toContainText(
      'LONG_RUNNING_BEFORE_RELOAD',
    );

    // Hot-reload the server mid-run.
    await srv.reload();

    await expect(
      page.locator('[data-testid="connection-badge"]', { hasText: 'Live' }),
    ).toBeVisible({ timeout: 8_000 });
    await expect(modal.locator('[data-testid="progress-panel"]')).toContainText(
      'reattached',
    );

    const killBtn = modal.getByRole('button', { name: 'Kill Agent' });
    await expect(killBtn).toBeVisible();
    await killBtn.click();

    await expect(modal.getByRole('button', { name: 'Kill Agent' })).toHaveCount(
      0,
      {
        timeout: 8_000,
      },
    );
    await expect(modal.locator('[data-testid="comments-list"]')).toContainText(
      'Agent stopped by user.',
    );
  });

  test('renders the frontend in Vite dev mode with HMR connected and API/WS proxied without runtime errors', async ({
    page,
  }) => {
    const prevPort = process.env.PORT;
    process.env.PORT = String(srv.port);
    const viteServer = await createViteServer({
      server: { port: 0, host: '127.0.0.1' },
      logLevel: 'silent',
    });

    try {
      await viteServer.listen();
      const addr = viteServer.httpServer?.address();
      if (!addr || typeof addr === 'string') {
        throw new Error('Failed to obtain Vite dev server port');
      }
      const viteUrl = `http://127.0.0.1:${addr.port}`;

      const pageErrors: string[] = [];
      const consoleMessages: string[] = [];
      page.on('pageerror', (err) => pageErrors.push(err.message));
      page.on('console', (msg) => consoleMessages.push(msg.text()));

      await page.goto(viteUrl);

      await expect(
        page.locator('[data-testid="connection-badge"]', { hasText: 'Live' }),
      ).toBeVisible({
        timeout: 10_000,
      });
      await expect(page.getByText('Ideas Board')).toBeVisible();
      expect(pageErrors).toEqual([]);
      expect(
        consoleMessages.some((text) => text.includes('[vite] connected.')),
      ).toBe(true);

      // Verify proxied /api and /ws updates work live through the Vite dev server.
      const createRes = await fetch(`${viteUrl}/api/cards`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Vite HMR Proxy Card',
          column: 'todo',
        }),
      });
      expect(createRes.status).toBe(201);
      await expect(
        page.locator('[data-testid="card"]', {
          hasText: 'Vite HMR Proxy Card',
        }),
      ).toBeVisible();
    } finally {
      if (prevPort === undefined) {
        delete process.env.PORT;
      } else {
        process.env.PORT = prevPort;
      }
      await viteServer.close();
    }
  });
});
