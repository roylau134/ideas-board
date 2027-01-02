import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { cx } from './cx.js';

const stylesDir = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(stylesDir, '..');

function collectCssTsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectCssTsFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.css.ts')) {
      results.push(fullPath);
    }
  }
  return results;
}

describe('cx helper', () => {
  it('joins truthy class names and ignores falsy values', () => {
    assert.equal(cx('a', false, 'b', null, undefined, '', 'c'), 'a b c');
    assert.equal(cx(false, null, undefined), '');
    assert.equal(cx('single'), 'single');
  });
});

describe('Vanilla Extract scoped styles guard', () => {
  it('forbids raw global class selectors in globalStyle() calls across src/app/**/*.css.ts', () => {
    const files = collectCssTsFiles(appDir);
    assert.ok(
      files.length > 0,
      'Expected at least one *.css.ts file under src/app',
    );

    // Matches globalStyle( '...' or `...` ) where the selector contains a raw `.class-name`
    // (not an interpolated `${scopedClass}` reference).
    const globalStyleCallPattern = /globalStyle\(\s*(['"`])([\s\S]*?)\1/g;
    const rawClassSelectorPattern = /(^|[\s,>+~(])\.[a-zA-Z_-]/;
    const violations: string[] = [];

    for (const filePath of files) {
      const source = fs.readFileSync(filePath, 'utf8');
      for (const match of source.matchAll(globalStyleCallPattern)) {
        const selector = match[2];
        // Strip `${...}` template interpolations before checking for raw `.class` tokens
        const withoutInterpolations = selector.replace(/\$\{[^}]+\}/g, '');
        if (rawClassSelectorPattern.test(withoutInterpolations)) {
          const relPath = path.relative(appDir, filePath);
          violations.push(
            `${relPath}: globalStyle(${match[1]}${selector}${match[1]})`,
          );
        }
      }
    }

    assert.deepEqual(
      violations,
      [],
      `Found raw global class selectors in globalStyle() calls:\n${violations.join('\n')}`,
    );
  });
});
