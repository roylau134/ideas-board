import type { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { expect, test } from '@playwright/test';

import {
  getFreePort,
  startTestServer,
  stopChildGracefully,
  waitForServer,
} from '../src/server/test-helpers.js';

test.describe('Plan Review workflow (Playwright E2E)', () => {
  let tempDir = '';
  let baseUrl = '';
  let child: ChildProcess | undefined;

  test.beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-board-e2e-plan-'));
    const dataFile = path.join(tempDir, 'state.json');
    const stubCliPath = path.join(tempDir, 'stub-agent.mjs');

    fs.writeFileSync(
      stubCliPath,
      `const args = process.argv.slice(2);
const prompt = args[args.length - 1] ?? '';
if (prompt.includes('do NOT modify any files')) {
  console.log('PLAN_START');
  console.log([
    '## Approach',
    '1. Inspect codebase',
    '2. **Implement feature safely** with \`CardPlanSection\`',
    '3. Run full test suite',
    '',
    '## System Flow',
    '\`\`\`mermaid',
    'flowchart LR',
    '  TODO --> PlanReview[Plan Review]',
    '  PlanReview --> InProgress[In Progress]',
    '\`\`\`',
  ].join('\\n'));
  console.log('PLAN_END');
} else {
  console.log('Implementing approved plan...');
  console.log('PR_URL: https://github.com/acme/demo/pull/99');
}
`,
      'utf8',
    );

    const port = await getFreePort();
    baseUrl = `http://127.0.0.1:${port}`;
    child = await startTestServer({ port, dataFile });
    await waitForServer(baseUrl);

    await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoPath: tempDir,
        agentCommand: `${process.execPath} ${stubCliPath}`,
        autoPickupPaused: true,
      }),
    });
  });

  test.afterAll(async () => {
    if (child) {
      await stopChildGracefully(child);
    }
    if (tempDir) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  test('defaults to Plan First, syncs inline column toggle with Settings, drafts plan into Plan Review, and implements upon approval', async ({
    page,
  }) => {
    await page.goto(baseUrl);

    const planReviewCol = page.locator('section[data-testid="column"]', {
      has: page.locator('[data-testid="column-title"]', {
        hasText: 'Plan Review',
      }),
    });
    const planToggleBtn = planReviewCol.locator(
      '[data-testid="column-plan-btn"]',
    );

    // Default state: Plan First is ON and empty-state hint explains the workflow
    await expect(planToggleBtn).toHaveText('Plan First');
    await expect(planToggleBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(
      planReviewCol.locator('[data-testid="column-empty-hint"]'),
    ).toContainText(
      'TODO cards will draft a plan here for your approval before implementation.',
    );

    // Toggle Plan First OFF from the column header -> updates hint and Settings checkbox
    await planToggleBtn.click();
    await expect(planToggleBtn).toHaveText('Manual');
    await expect(planToggleBtn).toHaveAttribute('aria-pressed', 'false');
    await expect(
      planReviewCol.locator('[data-testid="column-empty-hint"]'),
    ).toContainText(
      'Plan-first is off. Toggle Plan First above, drag a card here, or click Draft Plan on a card.',
    );

    // Re-enable Require plan approval in Settings -> syncs back to column header
    await page.getByRole('button', { name: /Settings/i }).click();
    await page.getByRole('tab', { name: 'Workflow & Board' }).click();
    const planCheckbox = page.getByLabel(
      /Require plan approval before implementation/i,
    );
    await expect(planCheckbox).not.toBeChecked();
    await planCheckbox.check();
    await page.getByRole('button', { name: /Save Settings/i }).click();
    await expect(planToggleBtn).toHaveText('Plan First');
    await expect(planToggleBtn).toHaveAttribute('aria-pressed', 'true');

    // Create a new card in TODO
    await page.getByRole('button', { name: /New Card/i }).click();
    await page
      .getByPlaceholder(/Add dark mode toggle/i)
      .fill('Plan-first feature');
    await page
      .getByPlaceholder(/Details, acceptance criteria/i)
      .fill('Verify plan review before coding');
    await page.getByLabel('Initial Column').selectOption('todo');
    await page.getByRole('button', { name: /Create Card/i }).click();

    // Open card and click Run Agent Now -> should draft plan and move to Plan Review
    await page
      .locator('[data-testid="card"]', { hasText: 'Plan-first feature' })
      .click();
    await page.getByRole('button', { name: /Run Agent Now/i }).click();

    // Wait for Plan Review section with Awaiting Approval badge, formatted Markdown, and Mermaid SVG
    await expect(page.locator('[data-testid="plan-status-badge"]')).toHaveText(
      'Awaiting Approval',
      {
        timeout: 10_000,
      },
    );
    await expect(
      page.locator('[data-testid="plan-content"] h2', { hasText: 'Approach' }),
    ).toBeVisible();
    await expect(
      page.locator('[data-testid="plan-content"] strong', {
        hasText: 'Implement feature safely',
      }),
    ).toBeVisible();
    await expect(
      page.locator(
        '[data-testid="plan-content"] [data-testid="md-mermaid-diagram"] svg',
      ),
    ).toBeVisible({
      timeout: 10_000,
    });

    // Edit plan Markdown, attach a PNG screenshot, preview, and save
    await page.getByRole('button', { name: /^Edit$/i }).click();
    const editor = page.getByLabel('Implementation plan markdown');
    await expect(editor).toBeVisible();
    await editor.fill(
      (await editor.inputValue()) +
        '\n\n### User Note\n- Verified flow diagram',
    );

    const pngBuffer = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    );
    await page.locator('input[data-testid="plan-file-input"]').setInputFiles({
      name: 'wireframe.png',
      mimeType: 'image/png',
      buffer: pngBuffer,
    });
    await expect(editor).toHaveValue(/!\[wireframe\]\(\/api\/attachments\//, {
      timeout: 5_000,
    });

    await page.getByRole('tab', { name: /Preview/i }).click();
    await expect(
      page.locator('[data-testid="plan-content"] h3', { hasText: 'User Note' }),
    ).toBeVisible();
    await expect(
      page.locator('[data-testid="plan-content"] img[data-testid="md-image"]'),
    ).toBeVisible();

    await page.getByRole('button', { name: /Save Plan/i }).click();
    await expect(
      page.locator('[data-testid="plan-content"] h3', { hasText: 'User Note' }),
    ).toBeVisible();
    await expect(
      page.locator('[data-testid="plan-content"] img[data-testid="md-image"]'),
    ).toBeVisible();

    // Close modal and verify card is in Plan Review column with Plan ready badge
    await page.getByRole('button', { name: 'Close card modal' }).click();
    await expect(
      planReviewCol.locator('[data-testid="card"]', {
        hasText: 'Plan-first feature',
      }),
    ).toBeVisible();
    await expect(
      planReviewCol
        .locator('[data-testid="card"]', { hasText: 'Plan-first feature' })
        .locator('[data-testid="card-status-pill"]'),
    ).toHaveText('Plan ready');

    // Re-open card and verify sticky footer primary action is Approve & Implement (not Run Agent Now)
    await planReviewCol
      .locator('[data-testid="card"]', { hasText: 'Plan-first feature' })
      .click();
    const footerPrimaryBtn = page.locator(
      '[data-testid="modal-footer"] [data-testid="primary-action-btn"]',
    );
    await expect(footerPrimaryBtn).toHaveText('Approve & Implement');
    await expect(footerPrimaryBtn).toHaveAttribute('data-variant', 'approve');
    await expect(
      page
        .locator('[data-testid="modal-footer"]')
        .getByRole('button', { name: /Run Agent Now/i }),
    ).toHaveCount(0);
    await footerPrimaryBtn.click();

    // Plan becomes Approved and card moves to PR Review with PR #99
    await expect(page.locator('[data-testid="plan-status-badge"]')).toHaveText(
      'Approved',
      { timeout: 10_000 },
    );
    await page.getByRole('button', { name: 'Close card modal' }).click();

    const prReviewCol = page.locator('section[data-testid="column"]', {
      has: page.locator('[data-testid="column-title"]', {
        hasText: 'PR Review',
      }),
    });
    await expect(
      prReviewCol.locator('[data-testid="card"]', {
        hasText: 'Plan-first feature',
      }),
    ).toBeVisible({
      timeout: 10_000,
    });
    await expect(
      prReviewCol.locator('[data-testid="card"]', {
        hasText: 'Plan-first feature',
      }),
    ).toContainText('PR #99');
  });

  test('renders legacy JSON-escaped plan content cleanly as formatted Markdown and Mermaid', async ({
    page,
  }) => {
    // Create a card and save a legacy JSON-escaped plan (simulating pre-fix saved state)
    const createRes = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Legacy escaped plan card',
        description: 'Verify escaped plan renders cleanly',
        column: 'plan_review',
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { id: string };

    const escapedPlan =
      '\\n# Implementation Plan — Usability \\u0026 Flow\\n\\n## 1. Design\\n- Decode escaped newlines \\u0026 unicode\\n\\n```mermaid\\nflowchart LR\\n    TODO --\\u003e PlanReview[\\"Plan\\\\nReview\\"]\\n```\\n';
    const putRes = await fetch(`${baseUrl}/api/cards/${created.id}/plan`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: escapedPlan }),
    });
    expect(putRes.status).toBe(200);

    await page.goto(baseUrl);
    await page
      .locator('[data-testid="card"]', { hasText: 'Legacy escaped plan card' })
      .click();

    await expect(
      page.locator('[data-testid="plan-content"] h1', {
        hasText: 'Implementation Plan — Usability & Flow',
      }),
    ).toBeVisible();
    await expect(
      page.locator('[data-testid="plan-content"] h2', { hasText: '1. Design' }),
    ).toBeVisible();
    await expect(
      page.locator('[data-testid="plan-content"] li', {
        hasText: 'Decode escaped newlines & unicode',
      }),
    ).toBeVisible();
    await expect(
      page.locator(
        '[data-testid="plan-content"] [data-testid="md-mermaid-diagram"] svg',
      ),
    ).toBeVisible({
      timeout: 10_000,
    });
    await expect(
      page.locator('[data-testid="plan-content"]'),
    ).not.toContainText('\\u0026');
    await expect(
      page.locator('[data-testid="plan-content"]'),
    ).not.toContainText('\\n#');
  });

  test('moves card from Plan Review to In Progress immediately on Approve & Implement (both running and queued) then to PR Review', async ({
    page,
  }) => {
    const releaseFile = path.join(tempDir, 'release-e2e-approve.txt');
    if (fs.existsSync(releaseFile)) fs.unlinkSync(releaseFile);

    const gatedStubPath = path.join(tempDir, 'gated-e2e-stub.mjs');
    fs.writeFileSync(
      gatedStubPath,
      `import fs from 'node:fs';
const releaseFile = ${JSON.stringify(releaseFile)};
const timer = setInterval(() => {
  if (fs.existsSync(releaseFile)) {
    clearInterval(timer);
    console.log('Implementing approved plan...');
    console.log('PR_URL: https://github.com/acme/demo/pull/102');
  }
}, 40);
`,
      'utf8',
    );

    const cfgRes = await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoPath: tempDir,
        agentCommand: `${process.execPath} ${gatedStubPath}`,
        autoPickupPaused: true,
        requirePlanApproval: true,
        maxConcurrentCards: 1,
      }),
    });
    expect(cfgRes.status).toBe(200);

    // Seed two cards in Plan Review with plans ready for approval
    const res1 = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Approve immediate card',
        column: 'plan_review',
      }),
    });
    const card1 = (await res1.json()) as { id: string };
    await fetch(`${baseUrl}/api/cards/${card1.id}/plan`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: '## Plan 1\n1. Implement immediately' }),
    });

    const res2 = await fetch(`${baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Approve queued card',
        column: 'plan_review',
      }),
    });
    const card2 = (await res2.json()) as { id: string };
    await fetch(`${baseUrl}/api/cards/${card2.id}/plan`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: '## Plan 2\n1. Implement after slot frees',
      }),
    });

    await page.goto(baseUrl);

    const planReviewCol = page.locator('section[data-testid="column"]', {
      has: page.locator('[data-testid="column-title"]', {
        hasText: 'Plan Review',
      }),
    });
    const inProgressCol = page.locator('section[data-testid="column"]', {
      has: page.locator('[data-testid="column-title"]', {
        hasText: 'In Progress',
      }),
    });
    const prReviewCol = page.locator('section[data-testid="column"]', {
      has: page.locator('[data-testid="column-title"]', {
        hasText: 'PR Review',
      }),
    });

    // Both cards start in Plan Review
    await expect(
      planReviewCol.locator('[data-testid="card"]', {
        hasText: 'Approve immediate card',
      }),
    ).toBeVisible();
    await expect(
      planReviewCol.locator('[data-testid="card"]', {
        hasText: 'Approve queued card',
      }),
    ).toBeVisible();

    // Approve first card -> immediately moves to In Progress (Running)
    await planReviewCol
      .locator('[data-testid="card"]', { hasText: 'Approve immediate card' })
      .click();
    await page.getByRole('button', { name: /Approve & Implement/i }).click();
    await expect(page.locator('[data-testid="plan-status-badge"]')).toHaveText(
      'Approved',
      { timeout: 10_000 },
    );
    await page.getByRole('button', { name: 'Close card modal' }).click();

    await expect(
      planReviewCol.locator('[data-testid="card"]', {
        hasText: 'Approve immediate card',
      }),
    ).toHaveCount(0);
    await expect(
      inProgressCol.locator('[data-testid="card"]', {
        hasText: 'Approve immediate card',
      }),
    ).toBeVisible({ timeout: 10_000 });

    // Approve second card while first is still running -> immediately moves to In Progress (Queued)
    await planReviewCol
      .locator('[data-testid="card"]', { hasText: 'Approve queued card' })
      .click();
    await page.getByRole('button', { name: /Approve & Implement/i }).click();
    await expect(page.locator('[data-testid="plan-status-badge"]')).toHaveText(
      'Approved',
      { timeout: 10_000 },
    );
    await page.getByRole('button', { name: 'Close card modal' }).click();

    await expect(
      planReviewCol.locator('[data-testid="card"]', {
        hasText: 'Approve queued card',
      }),
    ).toHaveCount(0);
    await expect(
      inProgressCol.locator('[data-testid="card"]', {
        hasText: 'Approve queued card',
      }),
    ).toBeVisible({ timeout: 10_000 });

    // Release stub agent -> both cards finish and move to PR Review
    fs.writeFileSync(releaseFile, 'go', 'utf8');
    await expect(
      prReviewCol.locator('[data-testid="card"]', {
        hasText: 'Approve immediate card',
      }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(
      prReviewCol.locator('[data-testid="card"]', {
        hasText: 'Approve queued card',
      }),
    ).toBeVisible({ timeout: 15_000 });
  });
});
