import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { AUTO_REFRESH_INTERVAL_MS, type Card } from '../../../shared/types.js';

import {
  countPrTracking,
  extractBranchNames,
  extractMergedPrNumbersFromGitLog,
  extractPrUrl,
  extractReferencePrs,
  parseGithubPrUrl,
  parseGithubRemoteUrl,
  parseRemotePrItem,
} from './parsers.js';

const makeCard = (overrides?: Partial<Card>): Card => {
  return {
    id: 'card_1',
    title: 'Parser test card',
    description: '',
    column: 'pr_review',
    comments: [],
    agentStatus: 'idle',
    createdAt: '2026-12-28T00:00:00.000Z',
    updatedAt: '2026-12-28T00:00:00.000Z',
    ...overrides,
  };
};

describe('PR sync parsers', () => {
  it('uses a 30s default auto-refresh interval', () => {
    assert.equal(AUTO_REFRESH_INTERVAL_MS, 30_000);
  });

  it('parses valid GitHub PR URLs and rejects invalid ones', () => {
    assert.deepEqual(
      parseGithubPrUrl('https://github.com/acme/ideas/pull/42'),
      {
        owner: 'acme',
        repo: 'ideas',
        number: 42,
        canonicalUrl: 'https://github.com/acme/ideas/pull/42',
      },
    );

    assert.deepEqual(
      parseGithubPrUrl(
        'See https://github.com/acme/ideas-board/pull/7/files?w=1).',
      ),
      {
        owner: 'acme',
        repo: 'ideas-board',
        number: 7,
        canonicalUrl: 'https://github.com/acme/ideas-board/pull/7',
      },
    );

    assert.equal(
      parseGithubPrUrl('https://github.com/acme/ideas/issues/42'),
      null,
    );
    assert.equal(
      parseGithubPrUrl('https://gitlab.com/acme/ideas/pull/42'),
      null,
    );
    assert.equal(
      parseGithubPrUrl('https://github.com/acme/ideas/pull/0'),
      null,
    );
    assert.equal(parseGithubPrUrl('not a url'), null);
  });

  it('detects PR merge conflicts from both mergeable=CONFLICTING and mergeStateStatus=DIRTY', () => {
    assert.equal(
      parseRemotePrItem({
        number: 10,
        state: 'OPEN',
        isDraft: false,
        mergeable: 'CONFLICTING',
        mergeStateStatus: 'DIRTY',
      })?.mergeable,
      'conflicting',
    );
    assert.equal(
      parseRemotePrItem({
        number: 11,
        state: 'OPEN',
        isDraft: false,
        mergeable: 'UNKNOWN',
        mergeStateStatus: 'DIRTY',
      })?.mergeable,
      'conflicting',
    );
    assert.equal(
      parseRemotePrItem({
        number: 12,
        state: 'OPEN',
        isDraft: false,
        mergeable: 'MERGEABLE',
        mergeStateStatus: 'CLEAN',
      })?.mergeable,
      'mergeable',
    );
    assert.equal(
      parseRemotePrItem({
        number: 13,
        state: 'OPEN',
        isDraft: false,
        mergeable: 'UNKNOWN',
        mergeStateStatus: 'UNKNOWN',
      })?.mergeable,
      'unknown',
    );
  });

  it('extracts PR URL with expected precedence and ignores bare user comment URLs', () => {
    const withPrField = makeCard({
      prUrl: 'https://github.com/acme/repo/pull/10/files',
      comments: [
        {
          id: 'c1',
          author: 'agent',
          text: 'PR_URL: https://github.com/acme/repo/pull/99',
          createdAt: '2026-12-28T00:00:00.000Z',
        },
      ],
    });
    assert.equal(
      extractPrUrl(withPrField),
      'https://github.com/acme/repo/pull/10',
    );

    const withExplicitAndBare = makeCard({
      comments: [
        {
          id: 'c1',
          author: 'agent',
          text: 'PR_URL: https://github.com/acme/repo/pull/12',
          createdAt: '2026-12-28T00:00:00.000Z',
        },
        {
          id: 'c2',
          author: 'agent',
          text: 'Related reference: https://github.com/acme/repo/pull/13',
          createdAt: '2026-12-28T00:01:00.000Z',
        },
      ],
    });
    assert.equal(
      extractPrUrl(withExplicitAndBare),
      'https://github.com/acme/repo/pull/12',
    );

    const withAgentBareOnly = makeCard({
      comments: [
        {
          id: 'c1',
          author: 'agent',
          text: 'Opened https://github.com/acme/repo/pull/21 for review.',
          createdAt: '2026-12-28T00:00:00.000Z',
        },
      ],
    });
    assert.equal(
      extractPrUrl(withAgentBareOnly),
      'https://github.com/acme/repo/pull/21',
    );

    const withUserBareOnly = makeCard({
      comments: [
        {
          id: 'c1',
          author: 'user',
          text: 'Similar to https://github.com/acme/repo/pull/33',
          createdAt: '2026-12-28T00:00:00.000Z',
        },
      ],
    });
    assert.equal(extractPrUrl(withUserBareOnly), undefined);
  });

  it('parses GitHub HTTPS/SSH remote URLs, branch mentions, and merged PR numbers from git log', () => {
    assert.equal(
      parseGithubRemoteUrl('https://github.com/roylau134/ideas-board.git'),
      'roylau134/ideas-board',
    );
    assert.equal(
      parseGithubRemoteUrl('git@github.com:roylau134/ideas-board.git'),
      'roylau134/ideas-board',
    );
    assert.equal(
      parseGithubRemoteUrl('https://gitlab.com/acme/repo.git'),
      null,
    );

    const log = [
      'feat: add live logs (#11)',
      'Merge pull request #9 from roylau134/feat/auto-refresh-state',
      'chore: unrelated commit',
    ].join('\n');
    const merged = extractMergedPrNumbersFromGitLog(log);
    assert.deepEqual(
      Array.from(merged).sort((a, b) => a - b),
      [9, 11],
    );

    const branchCard = makeCard({
      comments: [
        {
          id: 'c1',
          author: 'agent',
          text: 'Implemented on branch `feat/auto-move-pr` and pushed.',
          createdAt: '2026-12-28T00:00:00.000Z',
        },
      ],
    });
    assert.deepEqual(extractBranchNames(branchCard), ['feat/auto-move-pr']);

    const counts = countPrTracking([
      makeCard({ id: 'a', prUrl: 'https://github.com/acme/app/pull/10' }),
      makeCard({ id: 'b' }),
      makeCard({
        id: 'c',
        column: 'todo',
        prUrl: 'https://github.com/acme/app/pull/11',
      }),
      makeCard({
        id: 'd',
        column: 'triage',
        prUrl: 'https://github.com/acme/app/pull/14',
      }),
      makeCard({
        id: 'e',
        column: 'plan_review',
        prUrl: 'https://github.com/acme/app/pull/15',
      }),
      makeCard({
        id: 'f',
        column: 'done',
        prUrl: 'https://github.com/acme/app/pull/12',
      }),
    ]);
    assert.deepEqual(counts, { trackedPrCards: 1, untrackedPrReviewCards: 1 });
  });

  it('extracts reference PRs from description and user comments and excludes them from bare/shorthand agent extraction', () => {
    const cardWithDescRef = makeCard({
      description:
        'Follow the pattern in https://github.com/acme/repo/pull/42/files and PR #43.',
      comments: [
        {
          id: 'c1',
          author: 'user',
          text: 'Also check https://github.com/acme/repo/pull/44 as reference.',
          createdAt: '2026-12-28T00:00:00.000Z',
        },
        {
          id: 'c2',
          author: 'agent',
          text: 'Reviewed https://github.com/acme/repo/pull/42, https://github.com/acme/repo/pull/44, and PR #43.',
          createdAt: '2026-12-28T00:01:00.000Z',
        },
      ],
    });

    const refs = extractReferencePrs(cardWithDescRef, 'acme/repo');
    assert.deepEqual(Array.from(refs).sort(), [
      'https://github.com/acme/repo/pull/42',
      'https://github.com/acme/repo/pull/43',
      'https://github.com/acme/repo/pull/44',
    ]);
    assert.equal(extractPrUrl(cardWithDescRef, 'acme/repo'), undefined);

    const cardWithRefAndNewBarePr = makeCard({
      description: 'Reference: https://github.com/acme/repo/pull/42',
      comments: [
        {
          id: 'c1',
          author: 'agent',
          text: 'Based on https://github.com/acme/repo/pull/42, opened https://github.com/acme/repo/pull/99.',
          createdAt: '2026-12-28T00:01:00.000Z',
        },
      ],
    });
    assert.equal(
      extractPrUrl(cardWithRefAndNewBarePr, 'acme/repo'),
      'https://github.com/acme/repo/pull/99',
    );

    const cardWithRefAndExplicitPr = makeCard({
      description: 'Reference: https://github.com/acme/repo/pull/42',
      comments: [
        {
          id: 'c1',
          author: 'agent',
          text: 'PR_URL: https://github.com/acme/repo/pull/100',
          createdAt: '2026-12-28T00:01:00.000Z',
        },
      ],
    });
    assert.equal(
      extractPrUrl(cardWithRefAndExplicitPr, 'acme/repo'),
      'https://github.com/acme/repo/pull/100',
    );
  });

  it('validates PR URLs against expected owner/repo case-insensitively and falls back to matching comments', () => {
    const mismatchedCard = makeCard({
      prUrl: 'https://github.com/acme/app/pull/11',
      comments: [
        {
          id: 'c1',
          author: 'agent',
          text: 'PR_URL: https://github.com/acme/app/pull/12',
          createdAt: '2026-12-28T00:00:00.000Z',
        },
        {
          id: 'c2',
          author: 'agent',
          text: 'Also saw https://github.com/other/repo/pull/13',
          createdAt: '2026-12-28T00:01:00.000Z',
        },
      ],
    });
    // Without expected repo (null/undefined), preserves backward compatibility
    assert.equal(
      extractPrUrl(mismatchedCard),
      'https://github.com/acme/app/pull/11',
    );
    assert.equal(
      extractPrUrl(mismatchedCard, null),
      'https://github.com/acme/app/pull/11',
    );
    // With expected repo, ignores all mismatched URLs
    assert.equal(
      extractPrUrl(mismatchedCard, 'roylau134/ideas-board'),
      undefined,
    );

    // Case-insensitive match
    const caseCard = makeCard({
      prUrl: 'https://github.com/RoyLau134/Ideas-Board/pull/55',
    });
    assert.equal(
      extractPrUrl(caseCard, 'roylau134/ideas-board'),
      'https://github.com/RoyLau134/Ideas-Board/pull/55',
    );

    // Fallback from mismatched card.prUrl to matching comment URL
    const fallbackCard = makeCard({
      prUrl: 'https://github.com/acme/app/pull/11',
      comments: [
        {
          id: 'c1',
          author: 'agent',
          text: 'PR_URL: https://github.com/roylau134/ideas-board/pull/71',
          createdAt: '2026-12-28T00:00:00.000Z',
        },
      ],
    });
    assert.equal(
      extractPrUrl(fallbackCard, 'roylau134/ideas-board'),
      'https://github.com/roylau134/ideas-board/pull/71',
    );

    // countPrTracking supports per-card repo resolver for multi-repo boards
    const multiRepoCounts = countPrTracking(
      [
        makeCard({
          id: 'r1-ok',
          repoId: 'repo-a',
          prUrl: 'https://github.com/org/repo-a/pull/1',
        }),
        makeCard({
          id: 'r1-bad',
          repoId: 'repo-a',
          prUrl: 'https://github.com/acme/app/pull/11',
        }),
        makeCard({
          id: 'r2-ok',
          repoId: 'repo-b',
          prUrl: 'https://github.com/org/repo-b/pull/2',
        }),
      ],
      (card) => (card.repoId === 'repo-b' ? 'org/repo-b' : 'org/repo-a'),
    );
    assert.deepEqual(multiRepoCounts, {
      trackedPrCards: 2,
      untrackedPrReviewCards: 1,
    });
  });
});
