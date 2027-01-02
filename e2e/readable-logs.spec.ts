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
    path.join(os.tmpdir(), 'ideas-board-readable-logs-e2e-'),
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

test('renders human-readable progress steps and agent logs instead of raw step_update jargon', async ({
  page,
}) => {
  const now = new Date().toISOString();
  const server = await startTestServer({
    config: {
      repoPath: process.cwd(),
      agentCommand: 'node -e "process.exit(0)"',
      autoPickupPaused: true,
    },
    cards: [
      {
        id: 'card-readable-log',
        title: 'Improve readable agent logs',
        description:
          'Verify non-dev friendly log entries in progress panel and comments.',
        column: 'pr_review',
        agentStatus: 'idle',
        prUrl: 'https://github.com/acme/ideas-board/pull/99',
        agentProgress: {
          mode: 'implement',
          command: 'agy -p',
          streamFormat: 'stream-json',
          startedAt: now,
          lastActivityAt: now,
          lastHeartbeatAt: now,
          finishedAt: now,
          phase: 'completed',
          currentActivity: 'Running read_file: /repo/src/app/App.tsx',
          eventCount: 5,
          outputBytes: 1024,
          recentSteps: [
            '[17:00:07] [Server] 🚀 Starting task using agy -p...',
            '[17:00:08] • step_update',
            '[17:00:08] 📋 Updated progress',
            '[17:00:09] 📋 Updated progress',
            '[17:00:09] 🔧 read_file: /repo/src/app/App.tsx',
            '[17:00:10] 📎 read_file (success)',
            '[17:00:12] 📋 Working on: Run unit tests (2/3 done)',
            '[17:00:20] 📊 Result: success (tokens: 500 in / 120 out, 4.2s)',
            '[17:00:21] [Server] ✅ Finished cleanly in 14s',
          ],
        },
        comments: [
          {
            id: 'cmt-agent-1',
            author: 'agent',
            text: [
              '[Server] 🤖 Starting task in `/repo` using `agy -p` (live stream-json)...',
              '[17:00:07] 🚀 Session started (Gemini Neon)',
              '[17:00:08] • step_update',
              '[17:00:08] 📋 Updated progress',
              '[17:00:09] 📋 Updated progress',
              '[17:00:09] 📋 Updated progress',
              '[17:00:09] 🔧 read_file: /repo/src/app/App.tsx',
              '[17:00:10] 📎 read_file (success)',
              '[17:00:11] 🔧 run_command: npm test',
              '[17:00:12] 📋 Working on: Run unit tests (2/3 done)',
              '[17:00:20] 📊 Result: success (tokens: 500 in / 120 out, 4.2s)',
            ].join('\n'),
            createdAt: now,
          },
          {
            id: 'cmt-system-1',
            author: 'system',
            text: '✅ Agent finished (exit 0) in 14s. PR ready for review: https://github.com/acme/ideas-board/pull/99',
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
    await page.getByText('Improve readable agent logs').click();

    const modal = page.locator('[data-testid="modal"]');
    await expect(modal).toBeVisible();

    // Progress panel should show human-readable labels and stack consecutive Updated progress lines
    const progressPanel = modal.locator('[data-testid="progress-panel"]');
    await expect(progressPanel).toContainText('Live stream');
    await expect(progressPanel).not.toContainText('stream-json');
    await expect(progressPanel).toContainText('Reading file: app/App.tsx');
    await expect(
      progressPanel.locator('[data-testid="progress-step"]', {
        hasText: 'Updated progress',
      }),
    ).toHaveCount(1);
    await expect(
      progressPanel.locator('[data-testid="log-repeat-badge"]'),
    ).toHaveText('×3');
    await expect(progressPanel).not.toContainText('step_update');

    // Progress panel should distinguish Server vs LLM steps
    await expect(
      progressPanel.locator(
        '[data-testid="progress-step"][data-source="server"] [data-testid="log-source-badge"][data-source="server"]',
      ),
    ).toHaveCount(2);
    await expect(
      progressPanel
        .locator(
          '[data-testid="progress-step"][data-source="llm"] [data-testid="log-source-badge"][data-source="llm"]',
        )
        .first(),
    ).toHaveText('LLM');

    // Agent comment should render readable rows by default, distinguish Server vs LLM, and stack consecutive Updated progress lines
    const agentComment = modal
      .locator('[data-testid="jira-comment"][data-author="agent"]')
      .first();
    await expect(
      agentComment.locator(
        '[data-testid="agent-log-row"][data-source="server"] [data-testid="log-source-badge"][data-source="server"]',
      ),
    ).toHaveText('Server');
    await expect(
      agentComment
        .locator(
          '[data-testid="agent-log-row"][data-source="llm"] [data-testid="log-source-badge"][data-source="llm"]',
        )
        .first(),
    ).toHaveText('LLM');
    await expect(
      agentComment.locator('[data-testid="agent-log-row"]', {
        hasText: 'Updated progress',
      }),
    ).toHaveCount(1);
    await expect(
      agentComment.locator('[data-testid="log-repeat-badge"]'),
    ).toHaveText('×4');
    await expect(agentComment).toContainText('Reading file: app/App.tsx');
    await expect(agentComment).toContainText('Running command: npm test');
    await expect(agentComment).toContainText('Finished successfully');
    await expect(agentComment).not.toContainText('step_update');

    // System comment renders with Server / System attribution and can be filtered via Server tab
    const systemComment = modal
      .locator('[data-testid="jira-comment"][data-author="system"]')
      .first();
    await expect(systemComment).toContainText('Server');
    await expect(
      systemComment.locator(
        '[data-testid="jira-role-badge"][data-author="system"]',
      ),
    ).toHaveText('System');
    await modal.getByRole('tab', { name: /Server/ }).click();
    await expect(
      modal.locator('[data-testid="jira-comment"][data-author="system"]'),
    ).toHaveCount(1);
    await expect(
      modal.locator('[data-testid="jira-comment"][data-author="agent"]'),
    ).toHaveCount(0);
    await modal.getByRole('tab', { name: /All/ }).click();

    // Toggling Raw shows the original raw log text including [Server] prefix
    await agentComment.getByRole('button', { name: 'Raw' }).click();
    await expect(agentComment).toContainText('[Server] 🤖 Starting task');
    await expect(agentComment).toContainText('[17:00:08] • step_update');
    await agentComment.getByRole('button', { name: 'Readable' }).click();
    await expect(agentComment).not.toContainText('step_update');
  } finally {
    await server.close();
  }
});
