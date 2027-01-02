import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { cx } from './cx.js';

const stylesDir = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(stylesDir, '..');

const collectCssTsFiles = (dir: string): string[] => {
  const results: string[] = [];
  fs.readdirSync(dir, { withFileTypes: true }).forEach((entry) => {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectCssTsFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.css.ts')) {
      results.push(fullPath);
    }
  });
  return results;
};

describe('cx helper', () => {
  it('joins truthy class names and ignores falsy values', () => {
    assert.equal(cx('a', false, 'b', null, undefined, '', 'c'), 'a b c');
    assert.equal(cx(false, null, undefined), '');
    assert.equal(cx('single'), 'single');
  });
});

describe('Vanilla Extract scoped styles guard', () => {
  it('forbids globalStyle() outside styles/base.css.ts and forbids raw global class selectors everywhere', () => {
    const files = collectCssTsFiles(appDir);
    assert.ok(
      files.length > 0,
      'Expected at least one *.css.ts file under src/app',
    );

    const globalStyleCallPattern = /globalStyle\(\s*(['"`])([\s\S]*?)\1/g;
    const rawClassSelectorPattern = /(^|[\s,>+~(])\.[a-zA-Z_-]/;
    const violations: string[] = [];

    files.forEach((filePath) => {
      const source = fs.readFileSync(filePath, 'utf8');
      const relPath = path.relative(appDir, filePath);
      const isBaseResetFile = relPath === path.join('styles', 'base.css.ts');

      Array.from(source.matchAll(globalStyleCallPattern)).forEach((match) => {
        const selector = match[2];
        if (!isBaseResetFile) {
          violations.push(
            `${relPath}: globalStyle(${match[1]}${selector}${match[1]}) is only allowed in styles/base.css.ts`,
          );
          return;
        }
        const withoutInterpolations = selector.replace(/\$\{[^}]+\}/g, '');
        if (rawClassSelectorPattern.test(withoutInterpolations)) {
          violations.push(
            `${relPath}: raw class selector in globalStyle(${match[1]}${selector}${match[1]})`,
          );
        }
      });
    });

    assert.deepEqual(
      violations,
      [],
      `Found forbidden globalStyle() usage:\n${violations.join('\n')}`,
    );
  });
});
