import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { expect, test } from '@playwright/test';

import { startIsolatedE2eServer } from './helpers.js';

interface ModelTestServer {
  baseUrl: string;
  tempDir: string;
  modelsFixtureFile: string;
  invocationLogFile: string;
  close: () => Promise<void>;
}

const startModelTestServer = async (): Promise<ModelTestServer> => {
  const mockDir = fs.mkdtempSync(
    path.join(os.tmpdir(), 'ideas-board-models-mock-'),
  );
  const mockBinDir = path.join(mockDir, 'bin');
  fs.mkdirSync(mockBinDir, { recursive: true });

  const modelsFixtureFile = path.join(mockDir, 'models.txt');
  const invocationLogFile = path.join(mockDir, 'agy-invocation.json');

  fs.writeFileSync(
    modelsFixtureFile,
    [
      'gemini-4-neon-high\tGemini Neon (High)',
      'gemini-4-carbon-medium\tGemini Carbon (Medium)',
      'claude-sonnet-5-5-high\tClaude Sonnet 5.5 (High)',
    ].join('\n') + '\n',
    'utf8',
  );

  const mockAgyPath = path.join(mockBinDir, 'agy');
  fs.writeFileSync(
    mockAgyPath,
    [
      '#!/usr/bin/env node',
      `const fs = require('node:fs');`,
      `const args = process.argv.slice(2);`,
      `if (args[0] === 'models') {`,
      `  process.stderr.write('Fetching available models...\\n');`,
      `  process.stdout.write(fs.readFileSync(process.env.MOCK_MODELS_FIXTURE, 'utf8'));`,
      `  process.exit(0);`,
      `}`,
      `fs.writeFileSync(`,
      `  process.env.MOCK_AGY_INVOCATION_LOG,`,
      `  JSON.stringify({ args, modelEnv: process.env.IDEAS_BOARD_AGENT_MODEL || '' }),`,
      `  'utf8',`,
      `);`,
      `console.log(JSON.stringify({ type: 'result', status: 'success', result: 'Completed with selected model' }));`,
      `process.exit(0);`,
    ].join('\n'),
    { mode: 0o755 },
  );

  try {
    const server = await startIsolatedE2eServer({
      prefix: 'ideas-board-models-e2e-',
      initGitRepo: false,
      mockGh: false,
      extraEnv: {
        MOCK_MODELS_FIXTURE: modelsFixtureFile,
        MOCK_AGY_INVOCATION_LOG: invocationLogFile,
        PATH: mockBinDir,
      },
    });
    return {
      baseUrl: server.baseUrl,
      tempDir: server.tempDir,
      modelsFixtureFile,
      invocationLogFile,
      async close() {
        await server.close();
        fs.rmSync(mockDir, { recursive: true, force: true });
      },
    };
  } catch (err) {
    fs.rmSync(mockDir, { recursive: true, force: true });
    throw err;
  }
};

test.describe('Local LLM available models dropdown & scan (Playwright E2E)', () => {
  let srv: ModelTestServer;

  test.beforeEach(async () => {
    srv = await startModelTestServer();
  });

  test.afterEach(async () => {
    await srv.close();
  });

  test('scans local models from header and settings, persists selection, and passes --model to agent CLI', async ({
    page,
  }) => {
    await fetch(`${srv.baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        repoPath: srv.tempDir,
        agentCommand: 'agy --dangerously-skip-permissions -p',
        autoPickDelaySec: 60,
        autoPickupPaused: true,
        requirePlanApproval: false,
      }),
    });

    await fetch(`${srv.baseUrl}/api/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Run with selected local model',
        column: 'todo',
      }),
    });

    await page.goto(srv.baseUrl);

    const headerModelSelect = page.getByLabel('Available LLM model');
    const headerScanBtn = page.getByRole('button', {
      name: 'Scan local models',
    });

    await expect(headerModelSelect).toBeVisible();
    await expect(headerModelSelect).toHaveValue('');
    await expect(headerScanBtn).toBeVisible();

    // Click Scan in header -> populates dropdown from mock agy models
    await headerScanBtn.click();
    await expect(headerModelSelect.locator('option')).toHaveCount(4); // Default + 3 scanned
    await expect(
      headerModelSelect.locator('option[value="gemini-4-neon-high"]'),
    ).toHaveText('Gemini Neon (High)');
    await expect(
      headerModelSelect.locator('option[value="claude-sonnet-5-5-high"]'),
    ).toHaveText('Claude Sonnet 5.5 (High)');

    // Select a model directly in header and verify persistence across reload
    await headerModelSelect.selectOption('gemini-4-neon-high');
    await expect(headerModelSelect).toHaveValue('gemini-4-neon-high');

    await page.reload();
    await expect(headerModelSelect).toHaveValue('gemini-4-neon-high');
    await expect(headerModelSelect.locator('option')).toHaveCount(4);

    // Open Repo Settings modal and verify model dropdown + scan status
    await page.getByRole('button', { name: 'Repo Settings' }).click();
    const modal = page.locator('[data-testid="modal"]');
    await expect(modal).toBeVisible();
    await modal.getByRole('tab', { name: 'Agent & CLI' }).click();

    const settingsModelSelect = modal.getByLabel('Settings LLM model');
    await expect(settingsModelSelect).toHaveValue('gemini-4-neon-high');
    await expect(
      modal.locator('[data-testid="model-scan-status"][data-tone="success"]'),
    ).toContainText('Found 3 local models via agy models.');

    // Simulate a newly available local model and click "Scan Models" inside Settings
    fs.writeFileSync(
      srv.modelsFixtureFile,
      [
        'gemini-4-neon-high\tGemini Neon (High)',
        'gemini-4-carbon-medium\tGemini Carbon (Medium)',
        'claude-sonnet-5-5-high\tClaude Sonnet 5.5 (High)',
        'claude-opus-5-5-high\tClaude Opus 5.5 (High)',
      ].join('\n') + '\n',
      'utf8',
    );

    await modal.getByRole('button', { name: 'Scan Models' }).click();
    await expect(
      modal.locator('[data-testid="model-scan-status"][data-tone="success"]'),
    ).toContainText('Found 4 local models via agy models.');
    await expect(
      settingsModelSelect.locator('option[value="claude-opus-5-5-high"]'),
    ).toHaveText('Claude Opus 5.5 (High)');

    // Select the newly discovered model and save settings
    await settingsModelSelect.selectOption('claude-opus-5-5-high');
    await modal.getByRole('button', { name: 'Save Settings' }).click();
    await expect(modal).toHaveCount(0);

    // Header dropdown reflects the newly saved model
    await expect(headerModelSelect).toHaveValue('claude-opus-5-5-high');

    // Run a card and verify the mock agy CLI received --model claude-opus-5-5-high
    const todoCol = page.locator('section[data-testid="column"]').filter({
      has: page.locator('[data-testid="column-title"]', { hasText: 'TODO' }),
    });
    const prReviewCol = page.locator('section[data-testid="column"]').filter({
      has: page.locator('[data-testid="column-title"]', {
        hasText: 'PR Review',
      }),
    });

    await todoCol
      .locator('[data-testid="card"]', {
        hasText: 'Run with selected local model',
      })
      .click();
    const cardModal = page.locator('[data-testid="modal"]');
    await cardModal.getByRole('button', { name: 'Run Agent Now' }).click();
    await expect(
      cardModal.locator('[data-testid="comments-list"]'),
    ).toContainText('model: claude-opus-5-5-high');
    await cardModal.getByRole('button', { name: 'Close card modal' }).click();

    await expect(
      prReviewCol.locator('[data-testid="card"]', {
        hasText: 'Run with selected local model',
      }),
    ).toBeVisible();

    const invocation = JSON.parse(
      fs.readFileSync(srv.invocationLogFile, 'utf8'),
    ) as {
      args: string[];
      modelEnv: string;
    };
    expect(invocation.modelEnv).toBe('claude-opus-5-5-high');
    const modelIdx = invocation.args.indexOf('--model');
    expect(modelIdx).toBeGreaterThanOrEqual(0);
    expect(invocation.args[modelIdx + 1]).toBe('claude-opus-5-5-high');
  });

  test('shows a clear error message in Settings when scanning an unavailable CLI binary', async ({
    page,
  }) => {
    await page.goto(srv.baseUrl);
    await page.getByRole('button', { name: 'Repo Settings' }).click();
    const modal = page.locator('[data-testid="modal"]');
    await expect(modal).toBeVisible();
    await modal.getByRole('tab', { name: 'Agent & CLI' }).click();

    // Point agent command to a nonexistent agy binary and click Scan Models
    const cmdInput = modal.getByLabel('Local Agent CLI Command');
    await cmdInput.fill('/nonexistent/bin/agy -p');

    await modal.getByRole('button', { name: 'Scan Models' }).click();
    await expect(
      modal.locator('[data-testid="model-scan-status"][data-tone="error"]'),
    ).toContainText('was not found on this machine');
  });
});
