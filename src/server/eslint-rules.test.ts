import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';

import { ESLint } from 'eslint';

const repoRoot = path.resolve(import.meta.dirname, '..', '..');

const createLinter = () =>
  new ESLint({
    cwd: repoRoot,
    overrideConfigFile: path.join(repoRoot, 'eslint.config.js'),
  });

const lintSnippet = async (code: string, relativePath: string) => {
  const eslint = createLinter();
  const [result] = await eslint.lintText(code, {
    filePath: path.join(repoRoot, relativePath),
  });
  return result.messages;
};

describe('ESLint arrow-function rules', () => {
  it('allows arrow functions, async arrow functions, class methods, and object shorthand methods', async () => {
    const validTs = `
export const add = (a: number, b: number) => a + b;
export const fetchValue = async () => add(1, 2);
export const items = [1, 2, 3].map((n) => n * 2);

export class Tracker {
  value = 0;

  increment() {
    this.value += 1;
    return this.value;
  }
}

export const helper = {
  run() {
    return items.length;
  },
};
`;

    const messages = await lintSnippet(validTs, 'src/server/sample-valid.ts');
    const errors = messages.filter((m) => m.severity === 2);
    assert.deepEqual(errors, []);
  });

  it('rejects function declarations in TypeScript files', async () => {
    const invalidTs = `
export function add(a: number, b: number) {
  return a + b;
}
`;

    const messages = await lintSnippet(invalidTs, 'src/server/sample-decl.ts');
    const ruleIds = new Set(messages.map((m) => m.ruleId));
    assert.ok(
      ruleIds.has('func-style') || ruleIds.has('no-restricted-syntax'),
      `Expected func-style or no-restricted-syntax error, got: ${[...ruleIds].join(', ')}`,
    );
  });

  it('rejects function expressions assigned to variables', async () => {
    const invalidExpr = `
export const add = function (a: number, b: number) {
  return a + b;
};
`;

    const messages = await lintSnippet(
      invalidExpr,
      'src/server/sample-expr.ts',
    );
    const ruleIds = new Set(messages.map((m) => m.ruleId));
    assert.ok(
      ruleIds.has('no-restricted-syntax'),
      `Expected no-restricted-syntax error, got: ${[...ruleIds].join(', ')}`,
    );
  });

  it('rejects function callbacks', async () => {
    const invalidCallback = `
export const doubled = [1, 2, 3].map(function (n) {
  return n * 2;
});
`;

    const messages = await lintSnippet(
      invalidCallback,
      'src/server/sample-cb.ts',
    );
    const ruleIds = new Set(messages.map((m) => m.ruleId));
    assert.ok(
      ruleIds.has('prefer-arrow-callback') ||
        ruleIds.has('no-restricted-syntax'),
      `Expected prefer-arrow-callback or no-restricted-syntax error, got: ${[...ruleIds].join(', ')}`,
    );
  });

  it('enforces arrow functions in .mjs scripts', async () => {
    const invalidMjs = `
export function greet(name) {
  return name;
}
`;

    const messages = await lintSnippet(
      invalidMjs,
      'scripts/sample-invalid.mjs',
    );
    const ruleIds = new Set(messages.map((m) => m.ruleId));
    assert.ok(
      ruleIds.has('func-style') || ruleIds.has('no-restricted-syntax'),
      `Expected func-style or no-restricted-syntax error in .mjs, got: ${[...ruleIds].join(', ')}`,
    );
  });
});
