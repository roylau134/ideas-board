import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { RepoConfig } from '../types.js';

import {
  DEFAULT_REPO_ID,
  deriveRepoName,
  filterCardsByRepo,
  normalizeRepoConfig,
  resolveCardRepo,
} from './repos.js';

const baseConfig = (overrides: Partial<RepoConfig> = {}): RepoConfig => {
  return {
    repoPath: '',
    repoPrompt: '',
    agentCommand: 'agy chat',
    autoPickDelaySec: 5,
    autoPickupPaused: false,
    maxConcurrentCards: 2,
    requirePlanApproval: true,
    ...overrides,
  };
};

describe('shared/repos', () => {
  it('derives friendly repository names from paths', () => {
    assert.equal(deriveRepoName('/Users/dev/git/ideas-board'), 'ideas-board');
    assert.equal(deriveRepoName('/Users/dev/git/ideas-board/'), 'ideas-board');
    assert.equal(deriveRepoName('C:\\work\\my-service\\'), 'my-service');
    assert.equal(deriveRepoName('   ', 'Fallback'), 'Fallback');
    assert.equal(deriveRepoName(undefined), 'Default Repo');
  });

  it('migrates legacy single-repo config into repos[] and defaultRepoId', () => {
    const normalized = normalizeRepoConfig(
      baseConfig({
        repoPath: '/tmp/repo-alpha',
        repoPrompt: 'Use strict TypeScript.',
      }),
    );

    assert.equal(normalized.defaultRepoId, DEFAULT_REPO_ID);
    assert.equal(normalized.repos?.length, 1);
    assert.deepEqual(normalized.repos?.[0], {
      id: DEFAULT_REPO_ID,
      name: 'repo-alpha',
      path: '/tmp/repo-alpha',
      prompt: 'Use strict TypeScript.',
    });
    assert.equal(normalized.repoPath, '/tmp/repo-alpha');
    assert.equal(normalized.repoPrompt, 'Use strict TypeScript.');
  });

  it('normalizes multi-repo configs, deduplicates IDs, and mirrors default repo', () => {
    const normalized = normalizeRepoConfig(
      baseConfig({
        repoPath: '/old/ignored',
        repoPrompt: 'old',
        defaultRepoId: 'repo-b',
        repos: [
          {
            id: 'repo-a',
            name: '',
            path: ' /tmp/alpha/ ',
            prompt: 'Alpha prompt',
          },
          {
            id: 'repo-b',
            name: 'Backend API',
            path: '/tmp/beta',
            prompt: 'Beta prompt',
          },
          { id: 'repo-a', name: 'Dup Alpha', path: '/tmp/alpha-2', prompt: '' },
        ],
      }),
    );

    assert.equal(normalized.defaultRepoId, 'repo-b');
    assert.equal(normalized.repoPath, '/tmp/beta');
    assert.equal(normalized.repoPrompt, 'Beta prompt');
    assert.deepEqual(
      normalized.repos?.map((r) => ({ id: r.id, name: r.name, path: r.path })),
      [
        { id: 'repo-a', name: 'alpha', path: '/tmp/alpha/' },
        { id: 'repo-b', name: 'Backend API', path: '/tmp/beta' },
        { id: 'repo-a_2', name: 'Dup Alpha', path: '/tmp/alpha-2' },
      ],
    );
  });

  it('falls back to first repo when defaultRepoId is missing or deleted', () => {
    const normalized = normalizeRepoConfig(
      baseConfig({
        defaultRepoId: 'removed-id',
        repos: [
          {
            id: 'first',
            name: 'First',
            path: '/tmp/first',
            prompt: 'First prompt',
          },
          {
            id: 'second',
            name: 'Second',
            path: '/tmp/second',
            prompt: 'Second prompt',
          },
        ],
      }),
    );

    assert.equal(normalized.defaultRepoId, 'first');
    assert.equal(normalized.repoPath, '/tmp/first');
    assert.equal(normalized.repoPrompt, 'First prompt');
  });

  it('resolves card repo by repoId with fallback to default repo', () => {
    const config = normalizeRepoConfig(
      baseConfig({
        defaultRepoId: 'repo-a',
        repos: [
          { id: 'repo-a', name: 'Alpha', path: '/tmp/alpha', prompt: 'Alpha' },
          { id: 'repo-b', name: 'Beta', path: '/tmp/beta', prompt: 'Beta' },
        ],
      }),
    );

    assert.equal(resolveCardRepo({ repoId: 'repo-b' }, config).id, 'repo-b');
    assert.equal(resolveCardRepo({ repoId: undefined }, config).id, 'repo-a');
    assert.equal(
      resolveCardRepo({ repoId: 'deleted-repo' }, config).id,
      'repo-a',
    );
  });

  it('filters cards by selected repository', () => {
    const config = normalizeRepoConfig(
      baseConfig({
        defaultRepoId: 'repo-a',
        repos: [
          { id: 'repo-a', name: 'Alpha', path: '/tmp/alpha', prompt: '' },
          { id: 'repo-b', name: 'Beta', path: '/tmp/beta', prompt: '' },
        ],
      }),
    );
    const cards = [
      { id: '1', repoId: 'repo-a' },
      { id: '2', repoId: 'repo-b' },
      { id: '3' }, // inherits default repo-a
      { id: '4', repoId: 'deleted' }, // falls back to default repo-a
    ];

    assert.equal(filterCardsByRepo(cards, 'all', config).length, 4);
    assert.deepEqual(
      filterCardsByRepo(cards, 'repo-a', config).map((c) => c.id),
      ['1', '3', '4'],
    );
    assert.deepEqual(
      filterCardsByRepo(cards, 'repo-b', config).map((c) => c.id),
      ['2'],
    );
  });

  it('preserves valid repo color overrides and strips invalid values', () => {
    const normalized = normalizeRepoConfig(
      baseConfig({
        defaultRepoId: 'repo-a',
        repos: [
          {
            id: 'repo-a',
            name: 'Alpha',
            path: '/tmp/alpha',
            prompt: '',
            color: '  EMERALD ',
          },
          {
            id: 'repo-b',
            name: 'Beta',
            path: '/tmp/beta',
            prompt: '',
            color: '#ABCDEF',
          },
          {
            id: 'repo-c',
            name: 'Gamma',
            path: '/tmp/gamma',
            prompt: '',
            color: 'not-a-color',
          },
        ],
      }),
    );

    assert.equal(normalized.repos?.[0]?.color, 'emerald');
    assert.equal(normalized.repos?.[1]?.color, '#abcdef');
    assert.equal(normalized.repos?.[2]?.color, undefined);
    assert.equal('color' in (normalized.repos?.[2] ?? {}), false);
  });
});
