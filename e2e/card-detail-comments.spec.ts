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

async function startTestServer(
  initialState: Record<string, unknown>,
): Promise<TestServer> {
  const tempDir = fs.mkdtempSync(
    path.join(os.tmpdir(), 'ideas-board-card-detail-e2e-'),
  );
  const dataFile = path.join(tempDir, 'state.json');
  fs.writeFileSync(dataFile, JSON.stringify(initialState, null, 2), 'utf8');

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
        }, 2_000);
        child.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
      });
      fs.rmSync(tempDir, { recursive: true, force: true });
    },
  };
}

test('renders 2-column card detail modal with JIRA-like comments, markdown rendering, and activity filters', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 820 });
  const now = new Date().toISOString();
  const server = await startTestServer({
    config: {
      repoPath: process.cwd(),
      agentCommand: 'node -e "process.exit(0)"',
      autoPickupPaused: true,
    },
    cards: [
      {
        id: 'card-detail-jira',
        title: 'Card detail 2-column JIRA comments',
        description: [
          '### Goal',
          'Render card details on the left and a **JIRA-style** comments stream on the right.',
          '- Supports `Markdown` in agent and user comments',
          '- Supports activity filter tabs',
        ].join('\n'),
        column: 'pr_review',
        agentStatus: 'idle',
        prUrl: 'https://github.com/roylau134/ideas-board/pull/42',
        comments: [
          {
            id: 'cmt-user-1',
            author: 'user',
            text: 'Please format **Markdown** output and add a `2-column` layout.',
            createdAt: now,
          },
          {
            id: 'cmt-agent-md',
            author: 'agent',
            text: [
              '[17:00:07] 🚀 Session started (Gemini Neon)',
              '[17:00:09] 🔧 edit_file: src/app/components/CardModal.tsx',
              '',
              '## Implementation Summary',
              '- Added a **2-column** modal layout',
              '- Rendered `MarkdownRenderer` inside comments',
              '',
              '```ts',
              'const layout = "two-column";',
              '```',
            ].join('\n'),
            createdAt: now,
          },
        ],
        createdAt: now,
        updatedAt: now,
      },
    ],
  });

  try {
    await page.goto(server.baseUrl);
    await page.getByText('Card detail 2-column JIRA comments').click();

    const modal = page.locator(
      '[data-testid="modal"][data-modal="card-detail"]',
    );
    await expect(modal).toBeVisible();

    // Verify 2-column layout: left details panel and right comments panel sit side-by-side
    const mainCol = modal.locator('[data-testid="card-detail-main"]');
    const commentsCol = modal.locator('[data-testid="card-detail-comments"]');
    await expect(mainCol).toBeVisible();
    await expect(commentsCol).toBeVisible();

    const mainBox = await mainCol.boundingBox();
    const commentsBox = await commentsCol.boundingBox();
    expect(mainBox).not.toBeNull();
    expect(commentsBox).not.toBeNull();
    expect(commentsBox!.x).toBeGreaterThanOrEqual(
      mainBox!.x + mainBox!.width - 2,
    );

    // Verify Markdown rendering in agent comment (heading, strong, inline code, code block)
    const agentComment = modal
      .locator('[data-testid="jira-comment"][data-author="agent"]')
      .first();
    await expect(agentComment.locator('h2')).toHaveText(
      'Implementation Summary',
    );
    await expect(
      agentComment.locator('strong', { hasText: '2-column' }),
    ).toBeVisible();
    await expect(
      agentComment.locator('code[data-testid="md-inline-code"]', {
        hasText: 'MarkdownRenderer',
      }),
    ).toBeVisible();
    await expect(
      agentComment.locator('pre[data-testid="md-code-block"]'),
    ).toContainText('const layout = "two-column";');
    // Log lines in the same comment still render as readable log rows
    await expect(agentComment).toContainText(
      'Editing file: components/CardModal.tsx',
    );

    // Verify Markdown rendering in user comment
    const userComment = modal
      .locator('[data-testid="jira-comment"][data-author="user"]')
      .first();
    await expect(
      userComment.locator('strong', { hasText: 'Markdown' }),
    ).toBeVisible();
    await expect(
      userComment.locator('code[data-testid="md-inline-code"]', {
        hasText: '2-column',
      }),
    ).toBeVisible();

    // Verify Raw / Readable toggle on agent comment
    await agentComment.getByRole('button', { name: 'Raw' }).click();
    await expect(
      agentComment.locator('[data-testid="comment-raw-text"]'),
    ).toContainText('## Implementation Summary');
    await agentComment.getByRole('button', { name: 'Readable' }).click();
    await expect(agentComment.locator('h2')).toHaveText(
      'Implementation Summary',
    );

    // Verify JIRA-like activity filter tabs
    const tabs = modal.locator('[data-testid="jira-comments-tabs"]');
    await tabs.getByRole('tab', { name: /Comments/ }).click();
    await expect(modal.locator('[data-testid="jira-comment"]')).toHaveCount(1);
    await expect(
      modal.locator('[data-testid="jira-comment"][data-author="user"]'),
    ).toHaveCount(1);

    await tabs.getByRole('tab', { name: /Agent/ }).click();
    await expect(modal.locator('[data-testid="jira-comment"]')).toHaveCount(1);
    await expect(
      modal.locator('[data-testid="jira-comment"][data-author="agent"]'),
    ).toHaveCount(1);

    await tabs.getByRole('tab', { name: /All/ }).click();
    await expect(modal.locator('[data-testid="jira-comment"]')).toHaveCount(2);

    if (process.env.CAPTURE_SCREENSHOT_PATH) {
      await page.screenshot({ path: process.env.CAPTURE_SCREENSHOT_PATH });
    }
  } finally {
    await server.close();
  }
});
