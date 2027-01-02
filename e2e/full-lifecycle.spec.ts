import fs from 'node:fs';

import { expect, test, type Page } from '@playwright/test';

import {
  buildDefaultStubAgentScript,
  startIsolatedE2eServer,
  type IsolatedE2eServer,
} from './helpers.js';

const getColumn = (page: Page, title: string) => {
  return page.locator('section[data-testid="column"]', {
    has: page.locator('[data-testid="column-title"]', { hasText: title }),
  });
};

test.describe('Full End-to-End Lifecycle (Cold Start -> Done)', () => {
  let srv: IsolatedE2eServer;

  test.beforeEach(async () => {
    srv = await startIsolatedE2eServer({
      prefix: 'ideas-board-e2e-lifecycle-',
    });
  });

  test.afterEach(async () => {
    await srv?.close();
  });

  test('completes full journey from uninitialized board setup through Plan Review, live In Progress, PR Review, and Merged -> Done with reload persistence', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    const agentCommand = srv.writeStubAgent(
      buildDefaultStubAgentScript({
        prUrl: 'https://github.com/acme/demo/pull/42',
        delayMs: 300,
      }),
    );

    // 1. Cold start: state.json does not exist yet, board renders cleanly with 0 cards
    expect(fs.existsSync(srv.dataFile)).toBe(false);
    await page.goto(srv.baseUrl);
    await expect(
      page.locator('[data-testid="connection-badge"]', { hasText: 'Live' }),
    ).toBeVisible();
    await expect(page.locator('section[data-testid="column"]')).toHaveCount(8);
    await expect(page.locator('[data-testid="card"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="repo-pill"]')).toContainText(
      'Set local repo path...',
    );

    // 2. Initial setup purely via Settings modal (no API pre-seeding)
    await page.getByRole('button', { name: /Repo Settings/i }).click();
    await page.locator('#settings-repo-path-0').fill(srv.repoDir);
    await page
      .locator('#settings-repo-prompt-0')
      .fill('Follow Testing Trophy approach.');
    await page.getByRole('tab', { name: 'Agent & CLI' }).click();
    await page.locator('#settings-agent-command').fill(agentCommand);
    await page.getByRole('button', { name: /Save Settings/i }).click();

    await expect(page.locator('[data-testid="repo-pill"]')).toContainText(
      srv.repoDir,
    );
    expect(fs.existsSync(srv.dataFile)).toBe(true);

    // Pause auto-pickup via header toggle so we drive every transition deterministically
    const pickupBtn = page.getByRole('button', { name: /Stop Pickup/i });
    await pickupBtn.click();
    await expect(
      page.locator('[data-testid="sync-banner-warning"]'),
    ).toContainText('LLM auto-pickup paused');

    // 3. Create a new card in Triage via New Card modal
    await page.getByRole('button', { name: /New Card/i }).click();
    await page
      .getByPlaceholder(/Add dark mode toggle/i)
      .fill('End-to-end lifecycle feature');
    await page
      .getByPlaceholder(/Details, acceptance criteria/i)
      .fill('Cover init setup through merged PR');
    await page.getByRole('button', { name: /Create Card/i }).click();

    const triageCol = getColumn(page, 'Triage');
    const todoCol = getColumn(page, 'TODO');
    const planReviewCol = getColumn(page, 'Plan Review');
    const inProgressCol = getColumn(page, 'In Progress');
    const prReviewCol = getColumn(page, 'PR Review');
    const doneCol = getColumn(page, 'Done');

    const triageCard = triageCol.locator('[data-testid="card"]', {
      hasText: 'End-to-end lifecycle feature',
    });
    await expect(triageCard).toBeVisible();
    await expect(triageCard).toContainText('IDEA-1');

    // 4. Open card, move Triage -> TODO, and draft plan into Plan Review
    await triageCard.click();
    const modal = page.locator('[data-testid="modal"]');
    await expect(modal).toBeVisible();
    await modal.locator('[data-testid="status-select"]').selectOption('todo');
    await expect(
      todoCol.locator('[data-testid="card"]', {
        hasText: 'End-to-end lifecycle feature',
      }),
    ).toBeVisible();

    await modal.getByRole('button', { name: /Run Agent Now/i }).click();

    // 5. Plan Review: verify Awaiting Approval badge, Markdown + Mermaid, edit & approve
    await expect(modal.locator('[data-testid="plan-status-badge"]')).toHaveText(
      'Awaiting Approval',
      {
        timeout: 10_000,
      },
    );
    await expect(
      modal.locator('[data-testid="plan-content"] h2', { hasText: 'Approach' }),
    ).toBeVisible();
    await expect(
      modal.locator(
        '[data-testid="plan-content"] [data-testid="md-mermaid-diagram"] svg',
      ),
    ).toBeVisible({
      timeout: 10_000,
    });
    await expect(
      planReviewCol.locator('[data-testid="card"]', {
        hasText: 'End-to-end lifecycle feature',
      }),
    ).toBeVisible();

    await modal.getByRole('button', { name: /^Edit$/i }).click();
    const planEditor = modal.getByLabel('Implementation plan markdown');
    await planEditor.fill(
      (await planEditor.inputValue()) + '\n\n### Reviewer Note\n- Looks great',
    );
    await modal.getByRole('button', { name: /Save Plan/i }).click();
    await expect(
      modal.locator('[data-testid="plan-content"] h3', {
        hasText: 'Reviewer Note',
      }),
    ).toBeVisible();

    // 6. Approve & Implement -> live WebSocket In Progress -> PR Review with PR #42
    srv.setMockPrs([
      {
        number: 42,
        state: 'OPEN',
        url: 'https://github.com/acme/demo/pull/42',
        mergeable: 'MERGEABLE',
        mergeStateStatus: 'CLEAN',
      },
    ]);

    await modal.getByRole('button', { name: /Approve & Implement/i }).click();
    await expect(
      inProgressCol.locator('[data-testid="card"]', {
        hasText: 'End-to-end lifecycle feature',
      }),
    ).toBeVisible({ timeout: 10_000 });

    // Wait for implementation to finish and move card to PR Review with PR #42
    const prCard = prReviewCol.locator('[data-testid="card"]', {
      hasText: 'End-to-end lifecycle feature',
    });
    await expect(prCard).toBeVisible({ timeout: 10_000 });
    await expect(prCard).toContainText('PR #42');
    await modal.getByRole('button', { name: 'Close card modal' }).click();

    // 7. Mock gh flips PR #42 to MERGED -> click Sync -> card auto-moves to Done
    srv.setMockPrs([
      {
        number: 42,
        state: 'MERGED',
        url: 'https://github.com/acme/demo/pull/42',
      },
    ]);

    await page.locator('[data-testid="refresh-trigger-btn"]').click();
    const doneCard = doneCol.locator('[data-testid="card"]', {
      hasText: 'End-to-end lifecycle feature',
    });
    await expect(doneCard).toBeVisible({ timeout: 10_000 });
    await expect(doneCard).toContainText('PR #42');

    // 8. Reload & deep-link (/?card=IDEA-1) persistence check
    await page.goto(`${srv.baseUrl}/?card=IDEA-1`);
    await expect(
      page.locator('[data-testid="connection-badge"]', { hasText: 'Live' }),
    ).toBeVisible();
    await expect(page.locator('[data-testid="repo-pill"]')).toContainText(
      srv.repoDir,
    );
    await expect(
      doneCol.locator('[data-testid="card"]', {
        hasText: 'End-to-end lifecycle feature',
      }),
    ).toBeVisible();
    await expect(page.locator('[data-testid="modal"]')).toBeVisible();
    await expect(page.locator('[data-testid="modal"]')).toContainText(
      'End-to-end lifecycle feature',
    );
    await expect(page.locator('[data-testid="modal"]')).toContainText('IDEA-1');
    await expect(
      page.locator('[data-testid="modal"] [data-testid="plan-status-badge"]'),
    ).toHaveText('Approved');
    expect(pageErrors).toEqual([]);
  });

  test('supports direct TODO -> In Progress -> PR Review when Plan First is off and moves Closed PR back to Triage', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    const agentCommand = srv.writeStubAgent(
      buildDefaultStubAgentScript({
        prUrl: 'https://github.com/acme/demo/pull/77',
        delayMs: 200,
      }),
    );

    await page.goto(srv.baseUrl);
    await expect(
      page.locator('[data-testid="connection-badge"]', { hasText: 'Live' }),
    ).toBeVisible();

    // Configure via Settings modal and pause auto-pickup
    await page.getByRole('button', { name: /Repo Settings/i }).click();
    await page.locator('#settings-repo-path-0').fill(srv.repoDir);
    await page.getByRole('tab', { name: 'Agent & CLI' }).click();
    await page.locator('#settings-agent-command').fill(agentCommand);
    await page.getByRole('button', { name: /Save Settings/i }).click();
    await page.getByRole('button', { name: /Stop Pickup/i }).click();

    // Toggle Plan First OFF from Plan Review column header
    const planReviewCol = getColumn(page, 'Plan Review');
    const planToggleBtn = planReviewCol.locator(
      '[data-testid="column-plan-btn"]',
    );
    await expect(planToggleBtn).toHaveText('Plan First');
    await planToggleBtn.click();
    await expect(planToggleBtn).toHaveText('Manual');

    // Create card directly in TODO
    await page.getByRole('button', { name: /New Card/i }).click();
    await page
      .getByPlaceholder(/Add dark mode toggle/i)
      .fill('Direct implementation card');
    await page.getByLabel('Initial Column').selectOption('todo');
    await page.getByRole('button', { name: /Create Card/i }).click();

    const todoCol = getColumn(page, 'TODO');
    const prReviewCol = getColumn(page, 'PR Review');
    const triageCol = getColumn(page, 'Triage');

    // Run Agent Now -> skips Plan Review and goes straight to PR Review with PR #77
    await todoCol
      .locator('[data-testid="card"]', {
        hasText: 'Direct implementation card',
      })
      .click();
    const modal = page.locator('[data-testid="modal"]');
    await modal.getByRole('button', { name: /Run Agent Now/i }).click();

    const prCard = prReviewCol.locator('[data-testid="card"]', {
      hasText: 'Direct implementation card',
    });
    await expect(prCard).toBeVisible({ timeout: 10_000 });
    await expect(prCard).toContainText('PR #77');
    await modal.getByRole('button', { name: 'Close card modal' }).click();

    // Mock gh reports PR #77 as CLOSED (unmerged) -> Sync moves card back to Triage
    srv.setMockPrs([
      {
        number: 77,
        state: 'CLOSED',
        url: 'https://github.com/acme/demo/pull/77',
      },
    ]);

    await page.locator('[data-testid="refresh-trigger-btn"]').click();
    await expect(
      triageCol.locator('[data-testid="card"]', {
        hasText: 'Direct implementation card',
      }),
    ).toBeVisible({
      timeout: 10_000,
    });
    expect(pageErrors).toEqual([]);
  });
});
