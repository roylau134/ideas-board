import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');

const readRepoFile = (relPath: string): string => {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
};

const collectFiles = (
  dirRelPath: string,
  predicate: (relPath: string) => boolean,
): string[] => {
  const results: string[] = [];
  const rootAbs = path.join(REPO_ROOT, dirRelPath);
  if (!fs.existsSync(rootAbs)) return results;

  const walk = (currentAbs: string) => {
    for (const entry of fs.readdirSync(currentAbs, { withFileTypes: true })) {
      const entryAbs = path.join(currentAbs, entry.name);
      if (entry.isDirectory()) {
        walk(entryAbs);
      } else if (entry.isFile()) {
        const rel = path
          .relative(REPO_ROOT, entryAbs)
          .split(path.sep)
          .join('/');
        if (predicate(rel)) {
          results.push(rel);
        }
      }
    }
  };

  walk(rootAbs);
  return results.sort();
};

const extractLocalMarkdownLinks = (markdown: string): string[] => {
  const links: string[] = [];
  const stripped = markdown.replace(/```[\s\S]*?```/g, '');
  const regex = /\[[^\]]+\]\(([^)]+)\)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(stripped)) !== null) {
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
    const cleanTarget = rawTarget.split('#')[0].split('?')[0];
    if (cleanTarget) {
      links.push(cleanTarget);
    }
  }
  return links;
};

describe('Testing documentation integrity', () => {
  const testingDoc = readRepoFile('docs/testing.md');
  const agentsDoc = readRepoFile('AGENTS.md');
  const readmeDoc = readRepoFile('README.md');
  const systemDiagramDoc = readRepoFile('docs/system-diagram.md');
  const pkg = JSON.parse(readRepoFile('package.json')) as {
    packageManager?: string;
    scripts: Record<string, string>;
  };

  it('defines the Testing Trophy Approach layers, decision matrix, harnesses, and LLM mandates in docs/testing.md', () => {
    const requiredSnippets = [
      'Testing Trophy Approach',
      'Core Mandate for Future LLMs',
      'origin/main',
      'Base',
      'Stem',
      'Body',
      'Top',
      'Playwright',
      'Change-to-Test Decision Matrix',
      'Test Suite Inventory',
      'IDEAS_BOARD_DATA_FILE',
      'IDEAS_BOARD_SYNC_INTERVAL_MS',
      'mock.timers',
      'src/server/test-helpers.ts',
      'Anti-Patterns to Avoid',
      'Pre-PR Verification Checklist',
      'docs/system-diagram.md',
    ];

    for (const snippet of requiredSnippets) {
      assert.ok(
        testingDoc.includes(snippet),
        `Expected docs/testing.md to include "${snippet}"`,
      );
    }
  });

  it('wires AGENTS.md and README.md to docs/testing.md and docs/system-diagram.md', () => {
    assert.ok(
      agentsDoc.includes('docs/testing.md'),
      'AGENTS.md must link to docs/testing.md',
    );
    assert.ok(
      agentsDoc.includes('docs/system-diagram.md'),
      'AGENTS.md must link to docs/system-diagram.md',
    );
    assert.ok(
      agentsDoc.includes('Testing Trophy Approach'),
      'AGENTS.md must reference the Testing Trophy Approach',
    );
    assert.ok(
      agentsDoc.includes('new commit') &&
        agentsDoc.includes('git rebase') &&
        agentsDoc.includes('git merge'),
      'AGENTS.md must document the append-only new-commit and merge-only (no rebase) git history policy',
    );
    assert.ok(
      testingDoc.includes('new commit') &&
        testingDoc.includes('git rebase') &&
        testingDoc.includes('git merge'),
      'docs/testing.md must document the append-only new-commit and merge-only (no rebase) git history policy',
    );
    assert.ok(
      readmeDoc.includes('docs/testing.md'),
      'README.md must link to docs/testing.md',
    );
    assert.ok(
      readmeDoc.includes('AGENTS.md'),
      'README.md must link to AGENTS.md',
    );
    assert.ok(
      readmeDoc.includes('docs/system-diagram.md'),
      'README.md must link to docs/system-diagram.md',
    );
    assert.ok(
      readmeDoc.includes('Testing Trophy Approach'),
      'README.md must reference the Testing Trophy Approach',
    );
    assert.ok(
      systemDiagramDoc.includes('Testing Architecture (Testing Trophy)'),
      'docs/system-diagram.md must include the Testing Architecture (Testing Trophy) section',
    );
    assert.ok(
      systemDiagramDoc.includes('Base --> Stem --> Body --> Top'),
      'docs/system-diagram.md must diagram the Base -> Stem -> Body -> Top Testing Trophy flow',
    );
  });

  it('contains only valid local markdown file links across all testing and architecture docs', () => {
    const docsToCheck = [
      'docs/testing.md',
      'AGENTS.md',
      'README.md',
      'docs/system-diagram.md',
    ];

    for (const docRelPath of docsToCheck) {
      const content = readRepoFile(docRelPath);
      const docDir = path.dirname(path.join(REPO_ROOT, docRelPath));
      const links = extractLocalMarkdownLinks(content);

      for (const linkTarget of links) {
        const resolved = path.resolve(docDir, linkTarget);
        assert.ok(
          fs.existsSync(resolved),
          `Broken markdown link "${linkTarget}" in ${docRelPath} (resolved to ${resolved})`,
        );
      }
    }
  });

  it('uses pnpm as the repository package manager and references only valid pnpm scripts defined in package.json', () => {
    assert.match(
      pkg.packageManager ?? '',
      /^pnpm@\d+\.\d+\.\d+/,
      'package.json must declare a pinned pnpm packageManager version',
    );
    assert.ok(
      fs.existsSync(path.join(REPO_ROOT, 'pnpm-lock.yaml')),
      'Expected pnpm-lock.yaml to exist',
    );
    assert.ok(
      !fs.existsSync(path.join(REPO_ROOT, 'package-lock.json')),
      'Expected legacy package-lock.json to be removed',
    );

    const docsToCheck: Array<[string, string]> = [
      ['docs/testing.md', testingDoc],
      ['AGENTS.md', agentsDoc],
      ['README.md', readmeDoc],
    ];
    const pnpmRunRegex = /\bpnpm run ([a-zA-Z0-9:_-]+)/g;

    for (const [docPath, content] of docsToCheck) {
      let match: RegExpExecArray | null;
      while ((match = pnpmRunRegex.exec(content)) !== null) {
        const scriptName = match[1];
        assert.ok(
          Object.prototype.hasOwnProperty.call(pkg.scripts, scriptName),
          `Document ${docPath} references unknown pnpm script "pnpm run ${scriptName}"`,
        );
      }
    }

    assert.ok(
      Object.prototype.hasOwnProperty.call(pkg.scripts, 'test'),
      'package.json must define a "test" script',
    );
  });

  it('registers every src/**/*.test.ts and e2e/*.spec.ts suite in docs/testing.md and docs/system-diagram.md without stale legacy paths', () => {
    const srcTests = collectFiles(
      'src',
      (rel) => rel.endsWith('.test.ts') || rel.endsWith('.test.tsx'),
    );
    const e2eTests = collectFiles('e2e', (rel) => rel.endsWith('.spec.ts'));
    const allSuites = [...srcTests, ...e2eTests];

    assert.ok(
      allSuites.length > 0,
      'Expected at least one test suite in src/ or e2e/',
    );

    for (const suitePath of allSuites) {
      assert.ok(
        testingDoc.includes(suitePath),
        `docs/testing.md must document test suite "${suitePath}"`,
      );
      assert.ok(
        systemDiagramDoc.includes(suitePath),
        `docs/system-diagram.md must document test suite "${suitePath}" in its Test Coverage Map`,
      );
    }

    const legacyPathPatterns: Array<{ label: string; pattern: RegExp }> = [
      {
        label: 'server/api.test.ts',
        pattern: /(?<![a-zA-Z0-9_/-])server\/api\.test\.ts\b/,
      },
      {
        label: 'server/ui.test.ts',
        pattern: /(?<![a-zA-Z0-9_/-])server\/ui\.test\.ts\b/,
      },
      {
        label: 'server/agent.test.ts',
        pattern: /(?<![a-zA-Z0-9_/-])server\/agent\.test\.ts\b/,
      },
      {
        label: 'server/testing-doc.test.ts',
        pattern: /(?<![a-zA-Z0-9_/-])server\/testing-doc\.test\.ts\b/,
      },
      { label: 'src/App.tsx', pattern: /(?<![a-zA-Z0-9_/-])src\/App\.tsx\b/ },
      {
        label: 'src/index.css',
        pattern: /(?<![a-zA-Z0-9_/-])src\/index\.css\b/,
      },
    ];
    for (const [docPath, content] of [
      ['docs/testing.md', testingDoc],
      ['AGENTS.md', agentsDoc],
      ['docs/system-diagram.md', systemDiagramDoc],
    ] as const) {
      for (const { label, pattern } of legacyPathPatterns) {
        assert.ok(
          !pattern.test(content),
          `${docPath} must not reference legacy repository path "${label}"`,
        );
      }
    }
  });
});
