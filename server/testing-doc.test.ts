import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');

function readRepoFile(relativePath: string): string {
  const fullPath = path.join(REPO_ROOT, relativePath);
  assert.equal(fs.existsSync(fullPath), true, `Expected ${relativePath} to exist`);
  return fs.readFileSync(fullPath, 'utf8');
}

function stripCodeFences(markdown: string): string {
  return markdown.replace(/```[\s\S]*?```/g, '');
}

function extractLocalMarkdownLinks(markdown: string): string[] {
  const links: string[] = [];
  const withoutCodeFences = stripCodeFences(markdown);
  const linkPattern = /\[[^\]]+\]\(([^)]+)\)/g;
  for (const match of withoutCodeFences.matchAll(linkPattern)) {
    const rawTarget = match[1].trim();
    if (
      !rawTarget ||
      rawTarget.startsWith('http://') ||
      rawTarget.startsWith('https://') ||
      rawTarget.startsWith('mailto:') ||
      rawTarget.startsWith('#')
    ) {
      continue;
    }
    const targetWithoutAnchor = rawTarget.split('#')[0];
    if (targetWithoutAnchor) {
      links.push(targetWithoutAnchor);
    }
  }
  return links;
}

describe('Chalice testing documentation and LLM instructions', () => {
  const docFiles = ['docs/testing.md', 'AGENTS.md', 'README.md', 'docs/system-diagram.md'];

  it('defines all four Chalice testing layers and LLM operating rules in docs/testing.md', () => {
    const testingDoc = readRepoFile('docs/testing.md');

    assert.match(testingDoc, /Static Analysis/i);
    assert.match(testingDoc, /Unit Tests/i);
    assert.match(testingDoc, /Integration/i);
    assert.match(testingDoc, /Playwright/i);

    for (const requiredToken of [
      'Chalice',
      'IDEAS_BOARD_DATA_FILE',
      'IDEAS_BOARD_SYNC_INTERVAL_MS',
      'mock.timers',
      'npm test',
      'npm run build',
      'system-diagram.md',
      'Pre-PR Verification Checklist',
    ]) {
      assert.equal(
        testingDoc.includes(requiredToken),
        true,
        `Expected docs/testing.md to document "${requiredToken}"`,
      );
    }
  });

  it('directs future LLMs from root AGENTS.md and README.md to the Chalice testing guide', () => {
    const agentsDoc = readRepoFile('AGENTS.md');
    assert.match(agentsDoc, /Chalice/i);
    assert.equal(agentsDoc.includes('docs/testing.md'), true);
    assert.equal(agentsDoc.includes('docs/system-diagram.md'), true);
    assert.equal(agentsDoc.includes('Playwright'), true);
    assert.equal(agentsDoc.includes('npm test'), true);
    assert.equal(agentsDoc.includes('npm run build'), true);

    const readmeDoc = readRepoFile('README.md');
    assert.equal(readmeDoc.includes('docs/testing.md'), true);
    assert.equal(readmeDoc.includes('AGENTS.md'), true);
    assert.equal(readmeDoc.includes('npm test'), true);
  });

  it('has valid local markdown links across all testing and architecture docs', () => {
    for (const relDocPath of docFiles) {
      const content = readRepoFile(relDocPath);
      const docDir = path.dirname(path.join(REPO_ROOT, relDocPath));
      const links = extractLocalMarkdownLinks(content);

      for (const link of links) {
        const resolved = path.resolve(docDir, link);
        assert.equal(
          fs.existsSync(resolved),
          true,
          `Broken markdown link "${link}" in ${relDocPath} (resolved to ${resolved})`,
        );
      }
    }
  });

  it('references only defined npm scripts in docs/testing.md and AGENTS.md', () => {
    const pkg = JSON.parse(readRepoFile('package.json')) as { scripts?: Record<string, string> };
    const scripts = new Set(Object.keys(pkg.scripts ?? {}));
    const scriptRefPattern = /npm run ([a-zA-Z0-9:_-]+)/g;

    for (const relDocPath of ['docs/testing.md', 'AGENTS.md', 'README.md']) {
      const content = readRepoFile(relDocPath);
      for (const match of content.matchAll(scriptRefPattern)) {
        const scriptName = match[1];
        assert.equal(
          scripts.has(scriptName),
          true,
          `Unknown npm script "npm run ${scriptName}" referenced in ${relDocPath}`,
        );
      }
    }
  });

  it('documents every server/*.test.ts suite in docs/system-diagram.md', () => {
    const systemDiagram = readRepoFile('docs/system-diagram.md');
    assert.match(systemDiagram, /Testing Architecture \(Chalice Approach\)/);

    const serverDir = path.join(REPO_ROOT, 'server');
    const testFiles = fs
      .readdirSync(serverDir)
      .filter((name) => name.endsWith('.test.ts'))
      .sort();

    assert.ok(testFiles.length > 0, 'Expected at least one server/*.test.ts file');

    for (const fileName of testFiles) {
      const suitePath = `server/${fileName}`;
      assert.equal(
        systemDiagram.includes(suitePath),
        true,
        `Test suite ${suitePath} is missing from docs/system-diagram.md Test Coverage Map.`,
      );
    }
  });
});
