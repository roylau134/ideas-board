import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';

interface RunningServer {
  baseUrl: string;
  tempDir: string;
  dataFile: string;
  stop: () => Promise<void>;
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
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/state`);
      if (res.ok) return;
    } catch {
      // retry until listening
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Server at ${baseUrl} failed to start in time`);
}

async function startBoardServer(options?: {
  initialState?: unknown;
}): Promise<RunningServer> {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-board-e2e-'));
  const dataFile = path.join(tempDir, 'state.json');
  if (options?.initialState !== undefined) {
    fs.writeFileSync(dataFile, JSON.stringify(options.initialState, null, 2), 'utf8');
  }

  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const tsxBin = path.join(process.cwd(), 'node_modules', '.bin', 'tsx');
  const child: ChildProcess = spawn(tsxBin, ['server/index.ts'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(port),
      IDEAS_BOARD_DATA_FILE: dataFile,
      IDEAS_BOARD_SYNC_INTERVAL_MS: '0',
      IDEAS_BOARD_HEARTBEAT_MS: '500',
    },
    stdio: 'pipe',
  });

  let stderr = '';
  child.stderr?.on('data', (chunk: Buffer) => {
    stderr += chunk.toString('utf8');
  });

  try {
    await waitForServer(baseUrl);
  } catch (err) {
    child.kill('SIGTERM');
    fs.rmSync(tempDir, { recursive: true, force: true });
    throw new Error(`${String(err)}\nServer stderr:\n${stderr}`);
  }

  return {
    baseUrl,
    tempDir,
    dataFile,
    async stop() {
      if (child.exitCode === null) {
        child.kill('SIGTERM');
        await new Promise<void>((resolve) => {
          const timer = setTimeout(() => {
            child.kill('SIGKILL');
            resolve();
          }, 2000);
          child.once('exit', () => {
            clearTimeout(timer);
            resolve();
          });
        });
      }
      fs.rmSync(tempDir, { recursive: true, force: true });
    },
  };
}

function columnSection(page: Page, title: string): Locator {
  return page
    .locator('section.column')
    .filter({ has: page.locator('.column-title', { hasText: new RegExp(`^${title}$`) }) });
}

async function openBoard(page: Page, baseUrl: string): Promise<void> {
  await page.goto(baseUrl);
  await expect(page.locator('.badge', { hasText: 'Live' })).toBeVisible();
}

async function configureBoard(
  baseUrl: string,
  config: {
    repoPath: string;
    agentCommand: string;
    repoPrompt?: string;
    autoPickDelaySec?: number;
    autoPickupPaused?: boolean;
  },
): Promise<void> {
  const res = await fetch(`${baseUrl}/api/config`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      repoPrompt: 'Run npm test before pushing',
      autoPickDelaySec: 60,
      autoPickupPaused: false,
      ...config,
    }),
  });
  expect(res.ok).toBe(true);
}

async function createCardViaApi(
  baseUrl: string,
  card: { title: string; description?: string; column: string; prUrl?: string },
): Promise<{ id: string }> {
  const createRes = await fetch(`${baseUrl}/api/cards`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: card.title,
      description: card.description ?? '',
      column: card.column,
    }),
  });
  expect(createRes.status).toBe(201);
  const created = (await createRes.json()) as { id: string };
  if (card.prUrl) {
    const patchRes = await fetch(`${baseUrl}/api/cards/${created.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prUrl: card.prUrl }),
    });
    expect(patchRes.status).toBe(200);
  }
  return created;
}

test.describe('Resolve Conflict button real Web UI E2E', () => {
  test('shows immediate live UI feedback, survives modal reopen, resolves conflicts, and returns to PR Review', async ({
    page,
  }) => {
    const srv = await startBoardServer();
    try {
      const promptFile = path.join(srv.tempDir, 'captured-prompt.txt');
      const gateFile = path.join(srv.tempDir, 'finish.gate');
      const agentScript = path.join(srv.tempDir, 'resolve-agent.mjs');

      fs.writeFileSync(
        agentScript,
        [
          `import fs from 'node:fs';`,
          `fs.writeFileSync(${JSON.stringify(promptFile)}, process.argv.at(-1) ?? '', 'utf8');`,
          `console.log(JSON.stringify({ type: 'init', model: 'Gemini Neon' }));`,
          `console.log(JSON.stringify({ type: 'tool_use', tool_name: 'run_command', parameters: { CommandLine: 'git rebase origin/main' } }));`,
          `const timer = setInterval(() => {`,
          `  if (fs.existsSync(${JSON.stringify(gateFile)})) {`,
          `    clearInterval(timer);`,
          `    console.log(JSON.stringify({ type: 'result', status: 'success', result: 'Resolved cleanly and pushed' }));`,
          `    process.exit(0);`,
          `  }`,
          `}, 40);`,
        ].join('\n'),
        'utf8',
      );

      await configureBoard(srv.baseUrl, {
        repoPath: srv.tempDir,
        agentCommand: `node ${agentScript}`,
      });

      // Card in PR Review WITHOUT prUrl — ensures Resolve Conflict stays visible after moving to In Progress.
      await createCardViaApi(srv.baseUrl, {
        title: 'Conflicted PR without link',
        description: 'Needs rebase onto main',
        column: 'pr_review',
      });

      await openBoard(page, srv.baseUrl);

      const prReviewCol = columnSection(page, 'PR Review');
      const inProgressCol = columnSection(page, 'In Progress');
      const cardOnBoard = prReviewCol.locator('.card', { hasText: 'Conflicted PR without link' });
      await expect(cardOnBoard).toBeVisible();

      await cardOnBoard.click();

      const modal = page.locator('.modal');
      await expect(modal).toBeVisible();

      const resolveBtn = modal.getByRole('button', { name: /Resolve Conflict/i });
      await expect(resolveBtn).toBeVisible();
      await expect(resolveBtn).toBeEnabled();

      await resolveBtn.click();

      // Immediate UI feedback in modal: button stays visible & spinning, header badge updates, pinned banner appears.
      const resolvingBtn = modal.getByRole('button', { name: /Resolving Conflicts/i });
      await expect(resolvingBtn).toBeVisible();
      await expect(resolvingBtn).toBeDisabled();
      await expect(modal.locator('.modal-header .status-resolving')).toHaveText(
        /Resolving conflicts/i,
      );
      await expect(modal.locator('.modal-feedback-banner')).toContainText(
        /Resolving merge conflicts/i,
      );
      await expect(modal.locator('.modal-feedback-banner')).toContainText(/Moved to In Progress/i);
      await expect(modal.locator('.progress-panel')).toContainText('Resolving Merge Conflicts');
      await expect(modal.locator('.progress-panel')).toContainText('git rebase origin/main');

      // Close modal and verify board card moved to In Progress with Resolve Conflict indicators.
      await modal.getByRole('button', { name: 'Close card modal' }).click();
      await expect(modal).toBeHidden();

      const runningBoardCard = inProgressCol.locator('.card', {
        hasText: 'Conflicted PR without link',
      });
      await expect(runningBoardCard).toBeVisible();
      await expect(runningBoardCard.locator('.status-resolving')).toHaveText(/Resolving conflicts/i);
      await expect(runningBoardCard.locator('.card-mode-resolve_conflict')).toHaveText(
        'Resolve Conflict',
      );

      // Reopen modal mid-run to verify session tracking recovers and shows completion banner when finished.
      await runningBoardCard.click();
      await expect(modal).toBeVisible();
      await expect(modal.locator('.modal-feedback-banner')).toContainText(
        /Resolving merge conflicts/i,
      );

      // Release agent to finish cleanly.
      fs.writeFileSync(gateFile, 'done', 'utf8');

      await expect(modal.locator('.modal-feedback-banner.modal-feedback-success')).toContainText(
        'Merge conflicts resolved',
      );
      await expect(modal.getByRole('button', { name: /^Resolve Conflict$/ })).toBeEnabled();
      await expect(modal.locator('.comments')).toContainText('Merge conflicts resolved (exit 0)');

      await modal.getByRole('button', { name: 'Close card modal' }).click();
      await expect(
        prReviewCol.locator('.card', { hasText: 'Conflicted PR without link' }),
      ).toBeVisible();

      const capturedPrompt = fs.readFileSync(promptFile, 'utf8');
      expect(capturedPrompt).toContain('Task Title: Conflicted PR without link');
      expect(capturedPrompt).toContain('Resolve any merge conflicts');
    } finally {
      await srv.stop();
    }
  });

  test('allows killing conflict resolution and keeps Resolve Conflict button visible to retry without prUrl', async ({
    page,
  }) => {
    const srv = await startBoardServer();
    try {
      const longScript = path.join(srv.tempDir, 'hang-agent.mjs');
      fs.writeFileSync(
        longScript,
        [
          `console.log(JSON.stringify({ type: 'init', model: 'Gemini Neon' }));`,
          `setInterval(() => {}, 1000);`,
        ].join('\n'),
        'utf8',
      );

      await configureBoard(srv.baseUrl, {
        repoPath: srv.tempDir,
        agentCommand: `node ${longScript}`,
      });

      await createCardViaApi(srv.baseUrl, {
        title: 'Killable conflict card',
        column: 'pr_review',
      });

      await openBoard(page, srv.baseUrl);
      await columnSection(page, 'PR Review')
        .locator('.card', { hasText: 'Killable conflict card' })
        .click();

      const modal = page.locator('.modal');
      await modal.getByRole('button', { name: /^Resolve Conflict$/ }).click();

      await expect(modal.getByRole('button', { name: /Resolving Conflicts/i })).toBeVisible();
      const killBtn = modal.getByRole('button', { name: 'Kill Agent' });
      await expect(killBtn).toBeVisible();
      await killBtn.click();

      await expect(modal.locator('.modal-feedback-banner.modal-feedback-warning')).toContainText(
        'Conflict resolution stopped',
      );

      // Even though the card is in In Progress without a prUrl, Resolve Conflict remains visible and enabled for retry.
      const retryBtn = modal.getByRole('button', { name: /^Resolve Conflict$/ });
      await expect(retryBtn).toBeVisible();
      await expect(retryBtn).toBeEnabled();
    } finally {
      await srv.stop();
    }
  });

  test('surfaces non-zero exit failure and lets user retry Resolve Conflict directly from modal', async ({
    page,
  }) => {
    const srv = await startBoardServer();
    try {
      const counterFile = path.join(srv.tempDir, 'attempt.txt');
      const flakyScript = path.join(srv.tempDir, 'flaky-resolve.mjs');
      fs.writeFileSync(
        flakyScript,
        [
          `import fs from 'node:fs';`,
          `const count = fs.existsSync(${JSON.stringify(counterFile)}) ? Number(fs.readFileSync(${JSON.stringify(counterFile)}, 'utf8')) : 0;`,
          `fs.writeFileSync(${JSON.stringify(counterFile)}, String(count + 1), 'utf8');`,
          `if (count === 0) {`,
          `  console.error('Simulated rebase conflict failure');`,
          `  setTimeout(() => process.exit(2), 120);`,
          `} else {`,
          `  console.log(JSON.stringify({ type: 'result', status: 'success', result: 'Fixed on retry' }));`,
          `  setTimeout(() => process.exit(0), 120);`,
          `}`,
        ].join('\n'),
        'utf8',
      );

      await configureBoard(srv.baseUrl, {
        repoPath: srv.tempDir,
        agentCommand: `node ${flakyScript}`,
      });

      await createCardViaApi(srv.baseUrl, {
        title: 'Retryable conflict card',
        column: 'pr_review',
      });

      await openBoard(page, srv.baseUrl);
      await columnSection(page, 'PR Review')
        .locator('.card', { hasText: 'Retryable conflict card' })
        .click();

      const modal = page.locator('.modal');
      await modal.getByRole('button', { name: /^Resolve Conflict$/ }).click();

      await expect(modal.locator('.modal-feedback-banner.modal-feedback-error')).toContainText(
        'Conflict resolution failed',
      );
      await expect(modal.locator('.modal-feedback-banner.modal-feedback-error')).toContainText(
        'Exited with code 2',
      );

      // Retry button must still be visible and enabled even without prUrl.
      const retryBtn = modal.getByRole('button', { name: /^Resolve Conflict$/ });
      await expect(retryBtn).toBeVisible();
      await expect(retryBtn).toBeEnabled();
      await retryBtn.click();

      await expect(modal.locator('.modal-feedback-banner.modal-feedback-success')).toContainText(
        'Merge conflicts resolved',
      );
    } finally {
      await srv.stop();
    }
  });

  test('shows immediate pinned error banner for invalid repoPath, empty agentCommand, and missing CLI binary', async ({
    page,
  }) => {
    const srv = await startBoardServer();
    try {
      await createCardViaApi(srv.baseUrl, {
        title: 'Misconfigured conflict card',
        column: 'pr_review',
      });

      // 1. Invalid repoPath
      await configureBoard(srv.baseUrl, {
        repoPath: path.join(srv.tempDir, 'nonexistent-repo'),
        agentCommand: 'node -e process.exit(0)',
      });

      await openBoard(page, srv.baseUrl);
      await columnSection(page, 'PR Review')
        .locator('.card', { hasText: 'Misconfigured conflict card' })
        .click();

      const modal = page.locator('.modal');
      await modal.getByRole('button', { name: /^Resolve Conflict$/ }).click();

      await expect(modal.locator('.modal-feedback-banner.modal-feedback-error')).toContainText(
        'Action failed',
      );
      await expect(modal.locator('.modal-feedback-banner.modal-feedback-error')).toContainText(
        /invalid or missing local repo path/i,
      );
      await expect(modal.getByRole('button', { name: /^Resolve Conflict$/ })).toBeEnabled();

      // 2. Empty agentCommand
      await configureBoard(srv.baseUrl, {
        repoPath: srv.tempDir,
        agentCommand: '   ',
      });

      await modal.getByRole('button', { name: /^Resolve Conflict$/ }).click();
      await expect(modal.locator('.modal-feedback-banner.modal-feedback-error')).toContainText(
        /agent CLI command is empty/i,
      );
      await expect(modal.getByRole('button', { name: /^Resolve Conflict$/ })).toBeEnabled();

      // 3. Nonexistent binary (fast async ENOENT error racing HTTP 202)
      await configureBoard(srv.baseUrl, {
        repoPath: srv.tempDir,
        agentCommand: 'definitely-not-a-real-agent-binary-xyz -p',
      });

      await modal.getByRole('button', { name: /^Resolve Conflict$/ }).click();
      await expect(modal.locator('.modal-feedback-banner.modal-feedback-error')).toContainText(
        'Conflict resolution failed',
      );
      await expect(modal.locator('.modal-feedback-banner.modal-feedback-error')).toContainText(
        /Failed to launch/i,
      );
      await expect(modal.getByRole('button', { name: /^Resolve Conflict$/ })).toBeEnabled();
    } finally {
      await srv.stop();
    }
  });

  test('recovers stale running card on server restart so Resolve Conflict works cleanly in UI', async ({
    page,
  }) => {
    const nowIso = new Date().toISOString();
    const srv = await startBoardServer({
      initialState: {
        config: {
          repoPath: '',
          repoPrompt: '',
          agentCommand: 'node -e process.exit(0)',
          autoPickDelaySec: 60,
          autoPickupPaused: false,
        },
        cards: [
          {
            id: 'card_stale_1',
            title: 'Stale running conflict card',
            description: 'Left running before restart',
            column: 'in_progress',
            agentStatus: 'running',
            agentProgress: {
              pid: 999999,
              mode: 'resolve_conflict',
              command: 'agy -p',
              streamFormat: 'stream-json',
              startedAt: nowIso,
              lastActivityAt: nowIso,
              lastHeartbeatAt: nowIso,
              phase: 'running',
              currentActivity: 'Was resolving before crash',
              eventCount: 2,
              outputBytes: 120,
              recentSteps: [],
            },
            comments: [],
            createdAt: nowIso,
            updatedAt: nowIso,
          },
        ],
      },
    });

    try {
      await configureBoard(srv.baseUrl, {
        repoPath: srv.tempDir,
        agentCommand: 'node -e setTimeout(()=>process.exit(0),120)',
      });

      await openBoard(page, srv.baseUrl);
      const staleCard = columnSection(page, 'In Progress').locator('.card', {
        hasText: 'Stale running conflict card',
      });
      await expect(staleCard).toBeVisible();
      await expect(staleCard.locator('.status-resolving')).toHaveCount(0);

      await staleCard.click();
      const modal = page.locator('.modal');
      await expect(modal.locator('.comments')).toContainText(/server restart/i);

      const resolveBtn = modal.getByRole('button', { name: /^Resolve Conflict$/ });
      await expect(resolveBtn).toBeVisible();
      await expect(resolveBtn).toBeEnabled();
      await resolveBtn.click();

      await expect(modal.locator('.modal-feedback-banner.modal-feedback-success')).toContainText(
        'Merge conflicts resolved',
      );
    } finally {
      await srv.stop();
    }
  });

  test('still executes Resolve Conflict while LLM auto-pickup is paused and keeps narrow viewport layout clean', async ({
    page,
  }) => {
    const srv = await startBoardServer();
    try {
      await page.setViewportSize({ width: 900, height: 720 });
      await configureBoard(srv.baseUrl, {
        repoPath: srv.tempDir,
        agentCommand: 'node -e setTimeout(()=>process.exit(0),200)',
      });

      await createCardViaApi(srv.baseUrl, {
        title: 'Paused pickup conflict card',
        column: 'pr_review',
        prUrl: 'https://github.com/acme/ideas-board/pull/88',
      });

      await openBoard(page, srv.baseUrl);

      // Pause auto-pickup from header
      await page.getByRole('button', { name: 'Stop Pickup' }).click();
      await expect(page.locator('.sync-banner-warning')).toContainText('LLM auto-pickup paused');

      await columnSection(page, 'PR Review')
        .locator('.card', { hasText: 'Paused pickup conflict card' })
        .click();

      const modal = page.locator('.modal');
      const resolveBtn = modal.getByRole('button', { name: /^Resolve Conflict$/ });
      await expect(resolveBtn).toBeVisible();

      // Verify modal footer buttons do not clip horizontally outside modal bounds.
      const overflowCheck = await modal.evaluate((el) => {
        const modalRect = el.getBoundingClientRect();
        const buttons = Array.from(el.querySelectorAll('.modal-footer button'));
        return buttons.every((btn) => {
          const r = btn.getBoundingClientRect();
          return r.left >= modalRect.left - 1 && r.right <= modalRect.right + 1;
        });
      });
      expect(overflowCheck).toBe(true);

      await resolveBtn.click();
      await expect(modal.locator('.modal-feedback-banner.modal-feedback-success')).toContainText(
        'Merge conflicts resolved',
      );
    } finally {
      await srv.stop();
    }
  });
});
