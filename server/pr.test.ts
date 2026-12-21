import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { extractPrUrl, formatPrLabel, normalizePrUrl } from '../src/pr.js';
import type { Card } from '../src/types.js';
import {
  isHeadlessPermissionFailure,
  resolvePullRequest,
  type CommandResult,
  type CommandRunner,
} from './pr.js';

function makeCard(overrides?: Partial<Card>): Card {
  const now = new Date().toISOString();
  return {
    id: 'card_test',
    title: 'Fix PR creation bug',
    description: 'Ensure PR is created and pinned',
    column: 'in_progress',
    agentStatus: 'running',
    comments: [],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function createFakeRunner(
  handler: (cmd: string, args: string[], cwd: string) => CommandResult,
): { runCmd: CommandRunner; calls: Array<{ cmd: string; args: string[] }> } {
  const calls: Array<{ cmd: string; args: string[] }> = [];
  const runCmd: CommandRunner = async (cmd, args, cwd) => {
    calls.push({ cmd, args });
    return handler(cmd, args, cwd);
  };
  return { runCmd, calls };
}

describe('src/pr helpers', () => {
  it('extracts GitHub, GitLab, and Bitbucket PR/MR URLs', () => {
    assert.equal(
      extractPrUrl('Created PR at https://github.com/roylau134/ideas-board/pull/42.'),
      'https://github.com/roylau134/ideas-board/pull/42',
    );
    assert.equal(
      extractPrUrl('Opened MR (https://gitlab.com/org/team/repo/-/merge_requests/15)!'),
      'https://gitlab.com/org/team/repo/-/merge_requests/15',
    );
    assert.equal(
      extractPrUrl('PR: https://bitbucket.org/ws/repo/pull-requests/9]'),
      'https://bitbucket.org/ws/repo/pull-requests/9',
    );
  });

  it('picks the latest PR URL and ignores non-PR URLs', () => {
    assert.equal(
      extractPrUrl(
        [
          'Old: https://github.com/org/repo/pull/1',
          'List: https://github.com/org/repo/pulls',
          'New form: https://github.com/org/repo/pull/new/feat-branch',
          'PR_URL: https://github.com/org/repo/pull/7',
        ].join('\n'),
      ),
      'https://github.com/org/repo/pull/7',
    );
    assert.equal(extractPrUrl('https://github.com/org/repo/pull/new/foo'), undefined);
    assert.equal(extractPrUrl('nothing here'), undefined);
  });

  it('validates and normalizes PR URLs', () => {
    assert.equal(
      normalizePrUrl('  https://github.com/org/repo/pull/12. '),
      'https://github.com/org/repo/pull/12',
    );
    assert.equal(normalizePrUrl('javascript:alert(1)'), undefined);
    assert.equal(normalizePrUrl('ftp://example.com/pull/1'), undefined);
    assert.equal(normalizePrUrl('not-a-url'), undefined);
    assert.equal(normalizePrUrl('   '), undefined);
  });

  it('formats concise labels for pinned PR links', () => {
    assert.equal(formatPrLabel('https://github.com/org/repo/pull/42'), 'PR #42');
    assert.equal(formatPrLabel('https://gitlab.com/org/repo/-/merge_requests/15'), 'MR !15');
    assert.equal(formatPrLabel('https://bitbucket.org/org/repo/pull-requests/9'), 'PR #9');
    assert.equal(formatPrLabel('https://example.com/custom-review'), 'View PR');
  });

  it('detects headless permission denial output', () => {
    assert.equal(
      isHeadlessPermissionFailure(
        'jetski: no output produced — a tool required the "command" permission that headless mode cannot prompt for, so it was auto-denied.',
      ),
      true,
    );
    assert.equal(isHeadlessPermissionFailure('All tests passed.'), false);
  });
});

describe('resolvePullRequest', () => {
  it('allows non-git directories with no output (existing behavior)', async () => {
    const { runCmd } = createFakeRunner(() => ({ code: 128, stdout: '', stderr: 'not a git repo' }));
    const res = await resolvePullRequest({
      repoPath: '/tmp/not-git',
      card: makeCard(),
      agentOutput: '',
      runCmd,
    });
    assert.equal(res.status, 'ready');
    assert.equal(res.prUrl, undefined);
  });

  it('pins PR URL extracted from agent output without calling gh pr create', async () => {
    const { runCmd, calls } = createFakeRunner((cmd, args) => {
      if (cmd === 'git' && args[0] === 'rev-parse' && args[1] === '--is-inside-work-tree') {
        return { code: 0, stdout: 'true\n', stderr: '' };
      }
      if (cmd === 'git' && args[1] === '--abbrev-ref') return { code: 0, stdout: 'feat/x\n', stderr: '' };
      if (cmd === 'git' && args[1] === 'HEAD') return { code: 0, stdout: 'abc123\n', stderr: '' };
      if (cmd === 'git' && args[0] === 'symbolic-ref') return { code: 0, stdout: 'origin/main\n', stderr: '' };
      return { code: 1, stdout: '', stderr: '' };
    });

    const res = await resolvePullRequest({
      repoPath: '/tmp/repo',
      card: makeCard(),
      agentOutput: 'PR_URL: https://github.com/org/repo/pull/55',
      runCmd,
    });

    assert.equal(res.status, 'ready');
    assert.equal(res.prUrl, 'https://github.com/org/repo/pull/55');
    assert.equal(calls.some((c) => c.cmd === 'gh'), false);
  });

  it('discovers existing PR via gh pr view when agent omitted URL', async () => {
    const { runCmd, calls } = createFakeRunner((cmd, args) => {
      if (cmd === 'git' && args[1] === '--is-inside-work-tree') return { code: 0, stdout: 'true\n', stderr: '' };
      if (cmd === 'git' && args[1] === '--abbrev-ref') return { code: 0, stdout: 'feat/existing\n', stderr: '' };
      if (cmd === 'git' && args[1] === 'HEAD') return { code: 0, stdout: 'abc123\n', stderr: '' };
      if (cmd === 'git' && args[0] === 'symbolic-ref') return { code: 0, stdout: 'origin/main\n', stderr: '' };
      if (cmd === 'gh' && args[0] === 'pr' && args[1] === 'view') {
        return { code: 0, stdout: 'https://github.com/org/repo/pull/88\n', stderr: '' };
      }
      return { code: 1, stdout: '', stderr: '' };
    });

    const res = await resolvePullRequest({
      repoPath: '/tmp/repo',
      card: makeCard(),
      agentOutput: 'Done!',
      runCmd,
    });

    assert.equal(res.status, 'ready');
    assert.equal(res.prUrl, 'https://github.com/org/repo/pull/88');
    assert.equal(calls.some((c) => c.cmd === 'gh' && c.args[1] === 'create'), false);
  });

  it('pushes feature branch and runs gh pr create automatically when commits exist without PR', async () => {
    const { runCmd, calls } = createFakeRunner((cmd, args) => {
      if (cmd === 'git' && args[1] === '--is-inside-work-tree') return { code: 0, stdout: 'true\n', stderr: '' };
      if (cmd === 'git' && args[1] === '--abbrev-ref') return { code: 0, stdout: 'feat/auto-pr\n', stderr: '' };
      if (cmd === 'git' && args[1] === 'HEAD') return { code: 0, stdout: 'def456\n', stderr: '' };
      if (cmd === 'git' && args[0] === 'symbolic-ref') return { code: 0, stdout: 'origin/main\n', stderr: '' };
      if (cmd === 'gh' && args[1] === 'view') return { code: 1, stdout: '', stderr: 'no pull requests found' };
      if (cmd === 'git' && args[0] === 'rev-list') return { code: 0, stdout: '2\n', stderr: '' };
      if (cmd === 'git' && args[0] === 'push') return { code: 0, stdout: '', stderr: '' };
      if (cmd === 'gh' && args[1] === 'create') {
        return { code: 0, stdout: 'https://github.com/org/repo/pull/99\n', stderr: '' };
      }
      return { code: 0, stdout: '', stderr: '' };
    });

    const res = await resolvePullRequest({
      repoPath: '/tmp/repo',
      card: makeCard({ title: 'My Feature', description: 'Adds feature' }),
      agentOutput: 'Committed changes on feat/auto-pr',
      runCmd,
    });

    assert.equal(res.status, 'ready');
    assert.equal(res.prUrl, 'https://github.com/org/repo/pull/99');
    assert.equal(res.created, true);

    const pushCall = calls.find((c) => c.cmd === 'git' && c.args[0] === 'push');
    assert.deepEqual(pushCall?.args, ['push', '-u', 'origin', 'feat/auto-pr']);

    const createCall = calls.find((c) => c.cmd === 'gh' && c.args[1] === 'create');
    assert.deepEqual(createCall?.args, [
      'pr',
      'create',
      '--title',
      'My Feature',
      '--body',
      'Adds feature',
      '--head',
      'feat/auto-pr',
      '--base',
      'main',
    ]);
  });

  it('extracts existing PR URL when gh pr create reports it already exists', async () => {
    const { runCmd } = createFakeRunner((cmd, args) => {
      if (cmd === 'git' && args[1] === '--is-inside-work-tree') return { code: 0, stdout: 'true\n', stderr: '' };
      if (cmd === 'git' && args[1] === '--abbrev-ref') return { code: 0, stdout: 'feat/dup\n', stderr: '' };
      if (cmd === 'git' && args[1] === 'HEAD') return { code: 0, stdout: 'def456\n', stderr: '' };
      if (cmd === 'git' && args[0] === 'symbolic-ref') return { code: 0, stdout: 'origin/main\n', stderr: '' };
      if (cmd === 'gh' && args[1] === 'view') return { code: 1, stdout: '', stderr: '' };
      if (cmd === 'git' && args[0] === 'rev-list') return { code: 0, stdout: '1\n', stderr: '' };
      if (cmd === 'git' && args[0] === 'push') return { code: 0, stdout: '', stderr: '' };
      if (cmd === 'gh' && args[1] === 'create') {
        return {
          code: 1,
          stdout: '',
          stderr:
            'a pull request for branch "feat/dup" into branch "main" already exists:\nhttps://github.com/org/repo/pull/77\n',
        };
      }
      return { code: 0, stdout: '', stderr: '' };
    });

    const res = await resolvePullRequest({
      repoPath: '/tmp/repo',
      card: makeCard(),
      agentOutput: '',
      runCmd,
    });

    assert.equal(res.status, 'ready');
    assert.equal(res.prUrl, 'https://github.com/org/repo/pull/77');
  });

  it('reports error when git push fails', async () => {
    const { runCmd } = createFakeRunner((cmd, args) => {
      if (cmd === 'git' && args[1] === '--is-inside-work-tree') return { code: 0, stdout: 'true\n', stderr: '' };
      if (cmd === 'git' && args[1] === '--abbrev-ref') return { code: 0, stdout: 'feat/fail-push\n', stderr: '' };
      if (cmd === 'git' && args[1] === 'HEAD') return { code: 0, stdout: 'def456\n', stderr: '' };
      if (cmd === 'git' && args[0] === 'symbolic-ref') return { code: 0, stdout: 'origin/main\n', stderr: '' };
      if (cmd === 'gh' && args[1] === 'view') return { code: 1, stdout: '', stderr: '' };
      if (cmd === 'git' && args[0] === 'rev-list') return { code: 0, stdout: '1\n', stderr: '' };
      if (cmd === 'git' && args[0] === 'push') return { code: 128, stdout: '', stderr: 'Permission denied (publickey)' };
      return { code: 0, stdout: '', stderr: '' };
    });

    const res = await resolvePullRequest({
      repoPath: '/tmp/repo',
      card: makeCard(),
      agentOutput: '',
      runCmd,
    });

    assert.equal(res.status, 'error');
    assert.match(res.message, /failed to push to origin/);
    assert.match(res.message, /Permission denied/);
  });

  it('reports error when gh pr create fails', async () => {
    const { runCmd } = createFakeRunner((cmd, args) => {
      if (cmd === 'git' && args[1] === '--is-inside-work-tree') return { code: 0, stdout: 'true\n', stderr: '' };
      if (cmd === 'git' && args[1] === '--abbrev-ref') return { code: 0, stdout: 'feat/fail-pr\n', stderr: '' };
      if (cmd === 'git' && args[1] === 'HEAD') return { code: 0, stdout: 'def456\n', stderr: '' };
      if (cmd === 'git' && args[0] === 'symbolic-ref') return { code: 0, stdout: 'origin/main\n', stderr: '' };
      if (cmd === 'gh' && args[1] === 'view') return { code: 1, stdout: '', stderr: '' };
      if (cmd === 'git' && args[0] === 'rev-list') return { code: 0, stdout: '1\n', stderr: '' };
      if (cmd === 'git' && args[0] === 'push') return { code: 0, stdout: '', stderr: '' };
      if (cmd === 'gh' && args[1] === 'create') return { code: 1, stdout: '', stderr: 'gh auth login required' };
      return { code: 0, stdout: '', stderr: '' };
    });

    const res = await resolvePullRequest({
      repoPath: '/tmp/repo',
      card: makeCard(),
      agentOutput: '',
      runCmd,
    });

    assert.equal(res.status, 'error');
    assert.match(res.message, /failed to create a PR/);
    assert.match(res.message, /gh auth login required/);
  });

  it('reports error on headless permission denial instead of falsely moving to pr_review', async () => {
    const { runCmd } = createFakeRunner((cmd, args) => {
      if (cmd === 'git' && args[1] === '--is-inside-work-tree') return { code: 0, stdout: 'true\n', stderr: '' };
      if (cmd === 'git' && args[1] === '--abbrev-ref') return { code: 0, stdout: 'main\n', stderr: '' };
      if (cmd === 'git' && args[1] === 'HEAD') return { code: 0, stdout: 'aaa111\n', stderr: '' };
      if (cmd === 'git' && args[0] === 'symbolic-ref') return { code: 0, stdout: 'origin/main\n', stderr: '' };
      return { code: 0, stdout: '', stderr: '' };
    });

    const res = await resolvePullRequest({
      repoPath: '/tmp/repo',
      card: makeCard(),
      agentOutput:
        'jetski: no output produced — a tool required the "command" permission that headless mode cannot prompt for, so it was auto-denied.',
      runCmd,
    });

    assert.equal(res.status, 'error');
    assert.match(res.message, /headless mode/);
  });

  it('preserves existing card.prUrl on follow-up updates without opening a duplicate PR', async () => {
    const { runCmd, calls } = createFakeRunner((cmd, args) => {
      if (cmd === 'git' && args[1] === '--is-inside-work-tree') return { code: 0, stdout: 'true\n', stderr: '' };
      if (cmd === 'git' && args[1] === '--abbrev-ref') return { code: 0, stdout: 'feat/update\n', stderr: '' };
      if (cmd === 'git' && args[1] === 'HEAD') return { code: 0, stdout: 'bbb222\n', stderr: '' };
      if (cmd === 'git' && args[0] === 'symbolic-ref') return { code: 0, stdout: 'origin/main\n', stderr: '' };
      if (cmd === 'gh' && args[1] === 'view') return { code: 1, stdout: '', stderr: '' };
      return { code: 0, stdout: '', stderr: '' };
    });

    const res = await resolvePullRequest({
      repoPath: '/tmp/repo',
      card: makeCard({ prUrl: 'https://github.com/org/repo/pull/12' }),
      agentOutput: 'Pushed requested tweaks.',
      runCmd,
    });

    assert.equal(res.status, 'ready');
    assert.equal(res.prUrl, 'https://github.com/org/repo/pull/12');
    assert.equal(calls.some((c) => c.cmd === 'gh' && c.args[1] === 'create'), false);
  });

  it('reports error when agent commits directly on the default branch', async () => {
    const { runCmd } = createFakeRunner((cmd, args) => {
      if (cmd === 'git' && args[1] === '--is-inside-work-tree') return { code: 0, stdout: 'true\n', stderr: '' };
      if (cmd === 'git' && args[1] === '--abbrev-ref') return { code: 0, stdout: 'main\n', stderr: '' };
      if (cmd === 'git' && args[1] === 'HEAD') return { code: 0, stdout: 'new-head\n', stderr: '' };
      if (cmd === 'git' && args[0] === 'symbolic-ref') return { code: 0, stdout: 'origin/main\n', stderr: '' };
      return { code: 0, stdout: '', stderr: '' };
    });

    const res = await resolvePullRequest({
      repoPath: '/tmp/repo',
      card: makeCard(),
      agentOutput: '',
      startSnapshot: {
        isGitRepo: true,
        branch: 'main',
        head: 'old-head',
        defaultBranch: 'main',
        baseRef: 'origin/main',
      },
      runCmd,
    });

    assert.equal(res.status, 'error');
    assert.match(res.message, /committed directly on `main`/);
  });

  it('reports error when agent leaves uncommitted changes without a PR', async () => {
    const { runCmd } = createFakeRunner((cmd, args) => {
      if (cmd === 'git' && args[1] === '--is-inside-work-tree') return { code: 0, stdout: 'true\n', stderr: '' };
      if (cmd === 'git' && args[1] === '--abbrev-ref') return { code: 0, stdout: 'main\n', stderr: '' };
      if (cmd === 'git' && args[1] === 'HEAD') return { code: 0, stdout: 'same-head\n', stderr: '' };
      if (cmd === 'git' && args[0] === 'symbolic-ref') return { code: 0, stdout: 'origin/main\n', stderr: '' };
      if (cmd === 'git' && args[0] === 'status') return { code: 0, stdout: ' M src/App.tsx\n', stderr: '' };
      return { code: 0, stdout: '', stderr: '' };
    });

    const res = await resolvePullRequest({
      repoPath: '/tmp/repo',
      card: makeCard(),
      agentOutput: '',
      runCmd,
    });

    assert.equal(res.status, 'error');
    assert.match(res.message, /uncommitted changes/);
  });

  it('reports error when git repo exits 0 with no PR and no changes', async () => {
    const { runCmd } = createFakeRunner((cmd, args) => {
      if (cmd === 'git' && args[1] === '--is-inside-work-tree') return { code: 0, stdout: 'true\n', stderr: '' };
      if (cmd === 'git' && args[1] === '--abbrev-ref') return { code: 0, stdout: 'main\n', stderr: '' };
      if (cmd === 'git' && args[1] === 'HEAD') return { code: 0, stdout: 'same-head\n', stderr: '' };
      if (cmd === 'git' && args[0] === 'symbolic-ref') return { code: 0, stdout: 'origin/main\n', stderr: '' };
      if (cmd === 'git' && args[0] === 'status') return { code: 0, stdout: '', stderr: '' };
      return { code: 0, stdout: '', stderr: '' };
    });

    const res = await resolvePullRequest({
      repoPath: '/tmp/repo',
      card: makeCard(),
      agentOutput: '',
      runCmd,
    });

    assert.equal(res.status, 'error');
    assert.match(res.message, /no PR was created or found/);
  });
});
