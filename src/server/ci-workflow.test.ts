import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');
const CI_WORKFLOW_PATH = path.join(REPO_ROOT, '.github/workflows/ci.yml');

describe('GitHub Actions CI pipeline', () => {
  it('exists at .github/workflows/ci.yml', () => {
    assert.ok(
      fs.existsSync(CI_WORKFLOW_PATH),
      'Expected .github/workflows/ci.yml to exist',
    );
  });

  it('triggers on push and pull_request to main and supports manual dispatch', () => {
    const content = fs.readFileSync(CI_WORKFLOW_PATH, 'utf8');
    assert.match(content, /^on:\s*$/m);
    assert.match(content, /^\s+push:\s*$/m);
    assert.match(content, /^\s+pull_request:\s*$/m);
    assert.match(content, /branches:\s*\[main\]/);
    assert.match(content, /^\s+workflow_dispatch:\s*$/m);
  });

  it('configures least-privilege permissions and concurrency cancellation', () => {
    const content = fs.readFileSync(CI_WORKFLOW_PATH, 'utf8');
    assert.match(content, /^permissions:\s*$/m);
    assert.match(content, /^\s+contents:\s*read\s*$/m);
    assert.match(content, /^concurrency:\s*$/m);
    assert.match(content, /^\s+cancel-in-progress:\s*true\s*$/m);
  });

  it('installs dependencies with pnpm and runs build and unit/integration tests', () => {
    const content = fs.readFileSync(CI_WORKFLOW_PATH, 'utf8');
    assert.match(content, /uses:\s*actions\/checkout@v4/);
    assert.match(content, /uses:\s*pnpm\/action-setup@v4/);
    assert.match(content, /uses:\s*actions\/setup-node@v4/);
    assert.match(content, /cache:\s*pnpm/);
    assert.match(content, /run:\s*pnpm install --frozen-lockfile/);
    assert.match(content, /run:\s*pnpm lint/);
    assert.match(content, /run:\s*pnpm run format:check/);
    assert.match(content, /run:\s*pnpm run build/);
    assert.match(content, /run:\s*pnpm test/);
  });

  it('runs Playwright E2E tests after build-and-test succeeds', () => {
    const content = fs.readFileSync(CI_WORKFLOW_PATH, 'utf8');
    assert.match(content, /^\s+e2e:\s*$/m);
    assert.match(content, /^\s+needs:\s*build-and-test\s*$/m);
    assert.match(content, /pnpm exec playwright install --with-deps chromium/);
    assert.match(content, /run:\s*pnpm run test:e2e/);
  });
});
