import { expect, test } from '@playwright/test';

import { startIsolatedE2eServer } from './helpers.js';

const startTestServer = (initialState: Record<string, unknown>) =>
  startIsolatedE2eServer({
    prefix: 'ideas-board-initial-prompt-e2e-',
    initGitRepo: false,
    mockGh: false,
    initialState,
  });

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
