import { expect, test } from '@playwright/test';

import { startIsolatedE2eServer } from './helpers.js';

test('shows JIRA-style card IDs, syncs URL deep-links, copies share link, and supports custom prefix', async ({
  page,
}) => {
  const srv = await startIsolatedE2eServer({
    prefix: 'ideas-board-card-id-e2e-',
    initGitRepo: false,
    mockGh: false,
    initialState: {
      config: {
        repoPath: '',
        repoPrompt: '',
        agentCommand: 'agy',
        cardKeyPrefix: 'IDEA',
        autoPickDelaySec: 5,
        autoPickupPaused: true,
        maxConcurrentCards: 2,
        requirePlanApproval: false,
      },
      nextCardNumber: 3,
      cards: [
        {
          id: 'card_1',
          key: 'IDEA-1',
          title: 'Build JIRA-style card IDs',
          description:
            'Cards should have short sequential IDs and shareable URLs.',
          column: 'triage',
          agentStatus: 'idle',
          comments: [],
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
        {
          id: 'card_2',
          key: 'IDEA-2',
          title: 'Add deep linking support',
          description: 'Open card modal directly from ?card=IDEA-2',
          column: 'todo',
          agentStatus: 'idle',
          comments: [],
          createdAt: '2026-01-02T00:00:00.000Z',
          updatedAt: '2026-01-02T00:00:00.000Z',
        },
      ],
    },
  });

  try {
    await page.goto(srv.baseUrl);

    // Board cards display their JIRA-style ID badges
    const firstCard = page.locator('[data-testid="card"]', {
      hasText: 'Build JIRA-style card IDs',
    });
    await expect(
      firstCard.locator('[data-testid="card-key-badge"]'),
    ).toHaveText('IDEA-1');

    const secondCard = page.locator('[data-testid="card"]', {
      hasText: 'Add deep linking support',
    });
    await expect(
      secondCard.locator('[data-testid="card-key-badge"]'),
    ).toHaveText('IDEA-2');

    // Clicking a card opens the modal and updates the URL to /?card=IDEA-1
    await firstCard.click();
    const modal = page.locator('[data-testid="modal"]');
    await expect(modal).toBeVisible();
    await expect(modal.locator('[data-testid="card-key-badge"]')).toHaveText(
      'IDEA-1',
    );
    await expect(page).toHaveURL(`${srv.baseUrl}/?card=IDEA-1`);

    // Copy link button shows "Copied!" feedback
    const copyBtn = modal.getByRole('button', { name: 'Copy link to IDEA-1' });
    await expect(copyBtn).toBeVisible();
    await copyBtn.click();
    await expect(copyBtn).toContainText('Copied!');

    // Closing the modal clears the URL query parameter
    await modal.getByRole('button', { name: 'Close card modal' }).click();
    await expect(modal).toBeHidden();
    await expect(page).toHaveURL(`${srv.baseUrl}/`);

    // Deep-linking directly to /?card=IDEA-2 opens IDEA-2 immediately
    await page.goto(`${srv.baseUrl}/?card=IDEA-2`);
    await expect(page.locator('[data-testid="modal"]')).toBeVisible();
    await expect(
      page.locator('[data-testid="modal"] [data-testid="card-key-badge"]'),
    ).toHaveText('IDEA-2');
    await expect(page.locator('[data-testid="modal"]')).toContainText(
      'Add deep linking support',
    );

    // Deep-linking via /card/idea-1 (case-insensitive path) opens IDEA-1
    await page.goto(`${srv.baseUrl}/card/idea-1`);
    await expect(page.locator('[data-testid="modal"]')).toBeVisible();
    await expect(
      page.locator('[data-testid="modal"] [data-testid="card-key-badge"]'),
    ).toHaveText('IDEA-1');

    // Close modal and update prefix in Settings to PROJ
    await page
      .locator('[data-testid="modal"]')
      .getByRole('button', { name: 'Close card modal' })
      .click();
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('tab', { name: 'Workflow & Board' }).click();
    await page.locator('#settings-card-key-prefix').fill('proj');
    await page.getByRole('button', { name: 'Save Settings' }).click();

    // Create a new card and verify it gets PROJ-3
    await page.getByRole('button', { name: 'New Card' }).click();
    await page
      .locator('[data-testid="modal"]')
      .getByLabel('Title')
      .fill('Custom prefix task');
    await page.getByRole('button', { name: 'Create Card' }).click();

    const newCard = page.locator('[data-testid="card"]', {
      hasText: 'Custom prefix task',
    });
    await expect(newCard.locator('[data-testid="card-key-badge"]')).toHaveText(
      'PROJ-3',
    );
  } finally {
    await srv.close();
  }
});
