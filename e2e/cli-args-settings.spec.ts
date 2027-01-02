import fs from 'node:fs';
import path from 'node:path';

import { expect, test } from '@playwright/test';

import { startIsolatedE2eServer, type IsolatedE2eServer } from './helpers.js';

test.describe('CLI default -p and Settings CLI arguments auto-fetch checklist', () => {
  let server: IsolatedE2eServer;

  test.beforeEach(async () => {
    server = await startIsolatedE2eServer({
      prefix: 'ideas-board-cli-args-e2e-',
      initGitRepo: false,
      mockGh: false,
    });
  });

  test.afterEach(async () => {
    await server.close();
  });

  test('defaults to agy -p and auto-fetches CLI arguments from --help', async ({
    page,
  }) => {
    // 1. Fresh state defaults to `agy -p`
    const stateRes = await fetch(`${server.baseUrl}/api/state`);
    const initialState = (await stateRes.json()) as {
      config: { agentCommand: string };
    };
    expect(initialState.config.agentCommand).toBe('agy -p');

    // Create a stub CLI script to test dynamic --help fetching for any CLI binary
    const stubCliPath = path.join(server.tempDir, 'my-agent-cli');
    fs.writeFileSync(
      stubCliPath,
      `#!/bin/sh
cat <<'EOF'
Usage: my-agent-cli [options]

Options:
  -p, --print                     Print response non-interactively
  --dangerously-skip-permissions  Auto-approve all tool calls
  --sandbox                       Run inside isolated sandbox
EOF
`,
      { mode: 0o755 },
    );

    await page.goto(server.baseUrl);
    await page.getByRole('button', { name: /Settings/i }).click();
    await page.getByRole('tab', { name: 'Agent & CLI' }).click();

    const cmdInput = page.locator('#settings-agent-command');
    await expect(cmdInput).toHaveValue('agy -p');

    // 2. Point to stub CLI to verify dynamic --help fetching (deterministic across environments)
    await cmdInput.fill(`${stubCliPath} -p`);

    const argsGroup = page.getByRole('group', {
      name: 'Available my-agent-cli CLI arguments',
    });
    await expect(argsGroup).toBeVisible();

    const printCheckbox = argsGroup
      .locator('label', {
        has: page.locator('code', { hasText: /^-p, --print$/ }),
      })
      .locator('input[type="checkbox"]');
    const skipPermCheckbox = argsGroup
      .locator('label', { hasText: '--dangerously-skip-permissions' })
      .locator('input[type="checkbox"]');
    const sandboxCheckbox = argsGroup
      .locator('label', { hasText: '--sandbox' })
      .locator('input[type="checkbox"]');

    await expect(printCheckbox).toBeChecked();
    await expect(skipPermCheckbox).not.toBeChecked();
    await expect(sandboxCheckbox).not.toBeChecked();
    await expect(argsGroup).toContainText('Auto-approve all tool calls');

    // 3. Checking flags updates the command while keeping -p at the end
    await skipPermCheckbox.check();
    await expect(cmdInput).toHaveValue(
      `${stubCliPath} --dangerously-skip-permissions -p`,
    );

    await sandboxCheckbox.check();
    await expect(cmdInput).toHaveValue(
      `${stubCliPath} --dangerously-skip-permissions --sandbox -p`,
    );

    // 4. Save settings, reload, and verify persistence
    await page.getByRole('button', { name: 'Save Settings' }).click();
    await expect(cmdInput).toBeHidden();

    await page.reload();
    await page.getByRole('button', { name: /Settings/i }).click();
    await page.getByRole('tab', { name: 'Agent & CLI' }).click();
    await expect(cmdInput).toHaveValue(
      `${stubCliPath} --dangerously-skip-permissions --sandbox -p`,
    );
    await expect(printCheckbox).toBeChecked();
    await expect(skipPermCheckbox).toBeChecked();
    await expect(sandboxCheckbox).toBeChecked();

    // 5. Unchecking -p removes it from the command
    await printCheckbox.uncheck();
    await expect(cmdInput).toHaveValue(
      `${stubCliPath} --dangerously-skip-permissions --sandbox`,
    );

    // 6. Optional screenshot capture with real `agy -p` if requested
    const screenshotPath = process.env.CAPTURE_CLI_ARGS_SCREENSHOT;
    if (screenshotPath) {
      await cmdInput.fill('agy --dangerously-skip-permissions -p');
      const agyGroup = page.getByRole('group', {
        name: 'Available agy CLI arguments',
      });
      await expect(
        agyGroup.locator('[data-testid="cli-arg-item"]').first(),
      ).toBeVisible();
      await page
        .locator('[data-testid="modal"]')
        .screenshot({ path: screenshotPath });
    }

    // 7. Unknown nonexistent command hides the checklist
    await cmdInput.fill('nonexistent-cli-for-e2e-test');
    await expect(page.locator('[data-testid="cli-args-box"]')).toBeHidden();
  });
});
