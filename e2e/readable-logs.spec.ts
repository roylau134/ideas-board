import { expect, test } from '@playwright/test';

import { startIsolatedE2eServer } from './helpers.js';

const startTestServer = (initialState: Record<string, unknown>) =>
  startIsolatedE2eServer({
    prefix: 'ideas-board-readable-logs-e2e-',
    initGitRepo: false,
    mockGh: false,
    initialState,
  });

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
