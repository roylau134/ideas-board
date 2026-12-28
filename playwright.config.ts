import fs from 'node:fs';
import { chromium, defineConfig } from '@playwright/test';

function resolveChromiumChannel(): string | undefined {
  if (process.env.PLAYWRIGHT_CHANNEL) {
    return process.env.PLAYWRIGHT_CHANNEL;
  }

  try {
    const bundledPath = chromium.executablePath();
    if (bundledPath && fs.existsSync(bundledPath)) {
      return undefined;
    }
  } catch {
    // Fall through to system Chrome detection.
  }

  if (
    process.platform === 'darwin' &&
    fs.existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
  ) {
    return 'chrome';
  }

  return undefined;
}

const channel = resolveChromiumChannel();

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 30_000,
  expect: {
    timeout: 8_000,
  },
  reporter: [['list']],
  use: {
    headless: true,
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        browserName: 'chromium',
        ...(channel ? { channel } : {}),
      },
    },
  ],
});
