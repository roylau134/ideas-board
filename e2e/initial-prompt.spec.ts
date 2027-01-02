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
    path.join(os.tmpdir(), 'ideas-board-initial-prompt-e2e-'),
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

test('opens and closes the Initial LLM Prompt popup under the progress panel', async ({
  page,
}) => {
  const now = new Date().toISOString();
  const samplePrompt = [
    'Repository Context:',
    'Always build on main and cover every change with tests.',
    '',
    'Task Title: card LLM log',
    '',
    'Task Description:',
    'Add a popup button to inspect the initial prompt sent to the LLM.',
  ].join('\n');

  const server = await startTestServer({
    config: {
      repoPath: process.cwd(),
      agentCommand: 'node -e "process.exit(0)"',
      autoPickupPaused: true,
    },
    cards: [
      {
        id: 'card-with-prompt',
        title: 'Card with initial prompt',
        description: 'Has an initial prompt saved in agentProgress.',
        column: 'in_progress',
        agentStatus: 'running',
        agentProgress: {
          pid: 4242,
          mode: 'implement',
          command: 'agy -p',
          streamFormat: 'stream-json',
          initialPrompt: samplePrompt,
          startedAt: now,
          lastActivityAt: now,
          lastHeartbeatAt: now,
          phase: 'tool_use',
          currentActivity: 'Running tests',
          eventCount: 5,
          outputBytes: 1024,
          recentSteps: [
            '[11:00:00] 🚀 Starting implementation using agy -p...',
          ],
        },
        comments: [],
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'card-without-prompt',
        title: 'Legacy card without prompt',
        description: 'Older progress entry without initialPrompt.',
        column: 'pr_review',
        agentStatus: 'idle',
        agentProgress: {
          mode: 'implement',
          command: 'agy -p',
          streamFormat: 'text',
          startedAt: now,
          lastActivityAt: now,
          lastHeartbeatAt: now,
          phase: 'completed',
          currentActivity: 'Finished cleanly',
          eventCount: 2,
          outputBytes: 256,
          recentSteps: ['[11:00:00] ✅ Finished cleanly'],
          finishedAt: now,
        },
        comments: [],
        createdAt: now,
        updatedAt: now,
      },
    ],
  });

  try {
    await page.goto(server.baseUrl);

    // 1. Card with initialPrompt shows the button and opens the popup
    await page
      .locator('[data-testid="card-title"]', {
        hasText: 'Card with initial prompt',
      })
      .click();
    const viewPromptBtn = page.getByRole('button', {
      name: 'View Initial Prompt',
    });
    await expect(viewPromptBtn).toBeVisible();

    await viewPromptBtn.click();

    const promptDialog = page.getByRole('dialog', {
      name: 'Initial LLM Prompt',
    });
    await expect(promptDialog).toBeVisible();
    await expect(
      promptDialog.locator('[data-testid="prompt-modal-content"]'),
    ).toContainText('Repository Context:');
    await expect(
      promptDialog.locator('[data-testid="prompt-modal-content"]'),
    ).toContainText('Task Title: card LLM log');
    await expect(
      promptDialog.getByRole('button', { name: 'Copy' }),
    ).toBeVisible();

    // Closing with Escape closes only the prompt modal, keeping the card modal open
    await page.keyboard.press('Escape');
    await expect(promptDialog).toBeHidden();
    await expect(viewPromptBtn).toBeVisible();

    // Close card modal
    await page.getByRole('button', { name: 'Close card modal' }).click();

    // 2. Legacy card without initialPrompt does not show the button
    await page
      .locator('[data-testid="card-title"]', {
        hasText: 'Legacy card without prompt',
      })
      .click();
    await expect(
      page.getByRole('button', { name: 'View Initial Prompt' }),
    ).toHaveCount(0);
  } finally {
    await server.close();
  }
});
