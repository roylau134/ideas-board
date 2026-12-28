/**
 * System Diagram (PR Link Resolution, Card PR Badge, Refresh Merge & Store Persistence)
 *
 *   [Agent Output / Comments / User Pin]
 *                   |
 *                   v
 *        normalizePrUrl / resolveCardPrUrl (src/pr.ts)
 *          1. card.prUrl (canonicalized)
 *          2. Latest explicit `PR_URL: <url>` in any comment
 *          3. Latest bare PR URL in agent comments (ignores bare user URLs)
 *                   |
 *          +--------+--------+------------------+
 *          |                 |                  |
 *          v                 v                  v
 *   Store (server/store.ts)  mergeBoardState    getCardPrBadge (src/pr.ts)
 *   - load(): hydrates       - ignores stale    - builds direct-check card
 *     missing prUrl            snapshots          badge (href, label, title,
 *   - updateCard(): never    - recovers prUrl     ariaLabel, isGithub)
 *     wipes on undefined     - preserves
 *   - persists JSON on disk    syncStatus
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { BoardState, Card, SyncStatus } from '../src/types.js';
import {
  extractExplicitPrUrl,
  extractPrUrlFromText,
  formatPrLabel,
  getCardPrBadge,
  mergeBoardState,
  normalizePrUrl,
  parseGithubPrUrl,
  resolveCardPrUrl,
} from '../src/pr.js';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-board-pr-test-'));
process.env.IDEAS_BOARD_DATA_FILE = path.join(tempDir, 'default-state.json');

const { Store } = await import('./store.js');

function makeCard(overrides?: Partial<Card>): Card {
  const now = '2026-12-28T02:00:00.000Z';
  return {
    id: 'card_1',
    title: 'Sample card',
    description: '',
    column: 'pr_review',
    agentStatus: 'idle',
    comments: [],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeState(cards: Card[]): BoardState {
  return {
    config: {
      repoPath: '/repo',
      repoPrompt: '',
      agentCommand: 'agy -p',
      autoPickDelaySec: 5,
    },
    cards,
  };
}

describe('PR URL parsing, normalization, and formatting', () => {
  it('normalizes GitHub PR URLs to canonical form and preserves non-GitHub http(s) URLs', () => {
    assert.equal(
      normalizePrUrl('  https://github.com/acme/ideas-board/pull/42/files?w=1). '),
      'https://github.com/acme/ideas-board/pull/42',
    );
    assert.equal(
      normalizePrUrl('https://gitlab.com/acme/app/-/merge_requests/19.'),
      'https://gitlab.com/acme/app/-/merge_requests/19',
    );
    assert.equal(
      normalizePrUrl('https://bitbucket.org/acme/app/pull-requests/7/overview'),
      'https://bitbucket.org/acme/app/pull-requests/7/overview',
    );
    assert.equal(normalizePrUrl('javascript:alert(1)'), undefined);
    assert.equal(normalizePrUrl('not-a-url'), undefined);
    assert.equal(normalizePrUrl('   '), undefined);
    assert.equal(normalizePrUrl(null), undefined);
  });

  it('extracts explicit PR_URL and bare PR URLs across providers while rejecting non-PR links', () => {
    assert.equal(
      extractExplicitPrUrl('Done!\nPR_URL: https://github.com/acme/app/pull/10/files\n'),
      'https://github.com/acme/app/pull/10',
    );
    assert.equal(
      extractExplicitPrUrl(
        'PR_URL: https://github.com/acme/app/pull/1\nPR_URL: https://gitlab.com/acme/app/-/merge_requests/9',
      ),
      'https://gitlab.com/acme/app/-/merge_requests/9',
    );
    assert.equal(
      extractExplicitPrUrl('PR_URL: https://github.com/acme/app/issues/42'),
      undefined,
    );
    assert.equal(
      extractPrUrlFromText(
        'Mentioned https://github.com/acme/app/pull/3 and opened https://bitbucket.org/acme/app/pull-requests/8)',
      ),
      'https://bitbucket.org/acme/app/pull-requests/8',
    );
    assert.equal(extractPrUrlFromText('https://github.com/acme/app/pull/0'), undefined);
    assert.equal(parseGithubPrUrl('https://github.com/acme/app/pull/0'), null);
  });

  it('formats labels for GitHub, GitLab, Bitbucket, and generic URLs', () => {
    assert.equal(formatPrLabel('https://github.com/acme/app/pull/15'), 'PR #15');
    assert.equal(formatPrLabel('https://gitlab.com/acme/app/-/merge_requests/22'), 'MR !22');
    assert.equal(formatPrLabel('https://bitbucket.org/acme/app/pull-requests/4'), 'PR #4');
    assert.equal(formatPrLabel('https://git.internal.example/reviews/abc'), 'View PR');
    assert.equal(formatPrLabel('invalid'), 'View PR');
  });

  it('resolves card PR URL with precedence: card.prUrl > explicit PR_URL > agent bare URL', () => {
    const withDirect = makeCard({
      prUrl: 'https://github.com/acme/app/pull/11/commits',
      comments: [
        {
          id: 'c1',
          author: 'agent',
          text: 'PR_URL: https://github.com/acme/app/pull/99',
          createdAt: '2026-12-28T02:01:00.000Z',
        },
      ],
    });
    assert.equal(resolveCardPrUrl(withDirect), 'https://github.com/acme/app/pull/11');

    const withUserExplicit = makeCard({
      comments: [
        {
          id: 'c1',
          author: 'agent',
          text: 'Opened https://github.com/acme/app/pull/5',
          createdAt: '2026-12-28T02:01:00.000Z',
        },
        {
          id: 'c2',
          author: 'user',
          text: 'PR_URL: https://github.com/acme/app/pull/6',
          createdAt: '2026-12-28T02:02:00.000Z',
        },
      ],
    });
    assert.equal(resolveCardPrUrl(withUserExplicit), 'https://github.com/acme/app/pull/6');

    const withUserBareOnly = makeCard({
      comments: [
        {
          id: 'c1',
          author: 'user',
          text: 'Compare with https://github.com/acme/app/pull/77',
          createdAt: '2026-12-28T02:01:00.000Z',
        },
      ],
    });
    assert.equal(resolveCardPrUrl(withUserBareOnly), undefined);
  });

  it('builds a direct-check card PR badge from card.prUrl or comment fallback across providers', () => {
    const githubCard = makeCard({
      prUrl: 'https://github.com/roylau134/ideas-board/pull/10/files',
    });
    assert.deepEqual(getCardPrBadge(githubCard), {
      href: 'https://github.com/roylau134/ideas-board/pull/10',
      label: 'PR #10',
      title: 'Check PR #10 — https://github.com/roylau134/ideas-board/pull/10',
      ariaLabel: 'Check PR #10 in new tab',
      isGithub: true,
    });

    const commentRecoveredCard = makeCard({
      column: 'done',
      prUrl: undefined,
      comments: [
        {
          id: 'c1',
          author: 'agent',
          text: 'Opened merge request\nPR_URL: https://gitlab.com/acme/app/-/merge_requests/22',
          createdAt: '2026-12-28T02:01:00.000Z',
        },
      ],
    });
    assert.deepEqual(getCardPrBadge(commentRecoveredCard), {
      href: 'https://gitlab.com/acme/app/-/merge_requests/22',
      label: 'MR !22',
      title: 'Check MR !22 — https://gitlab.com/acme/app/-/merge_requests/22',
      ariaLabel: 'Check MR !22 in new tab',
      isGithub: false,
    });

    const noPrCard = makeCard({ prUrl: undefined, comments: [] });
    assert.equal(getCardPrBadge(noPrCard), null);
  });
});

describe('mergeBoardState across refreshes', () => {
  it('prevents a stale out-of-order refresh snapshot from dropping a newly captured prUrl', () => {
    const prev = makeState([
      makeCard({
        id: 'card_a',
        prUrl: 'https://github.com/acme/app/pull/12',
        updatedAt: '2026-12-28T02:05:00.000Z',
      }),
    ]);
    const staleNext = makeState([
      makeCard({
        id: 'card_a',
        prUrl: undefined,
        updatedAt: '2026-12-28T02:04:00.000Z',
      }),
    ]);

    const merged = mergeBoardState(prev, staleNext);
    assert.equal(merged.cards[0]?.prUrl, 'https://github.com/acme/app/pull/12');
    assert.equal(merged.cards[0]?.updatedAt, '2026-12-28T02:05:00.000Z');
  });

  it('hydrates missing prUrl from comments during refresh and preserves prUrl on equal timestamps', () => {
    const prev = makeState([
      makeCard({
        id: 'card_same_ts',
        prUrl: 'https://github.com/acme/app/pull/20',
        updatedAt: '2026-12-28T02:05:00.000Z',
      }),
    ]);
    const next = makeState([
      makeCard({
        id: 'card_same_ts',
        prUrl: undefined,
        updatedAt: '2026-12-28T02:05:00.000Z',
      }),
      makeCard({
        id: 'card_from_comment',
        prUrl: undefined,
        comments: [
          {
            id: 'c1',
            author: 'agent',
            text: 'PR_URL: https://github.com/acme/app/pull/21',
            createdAt: '2026-12-28T02:06:00.000Z',
          },
        ],
        updatedAt: '2026-12-28T02:06:00.000Z',
      }),
    ]);

    const merged = mergeBoardState(prev, next);
    assert.equal(merged.cards[0]?.prUrl, 'https://github.com/acme/app/pull/20');
    assert.equal(merged.cards[1]?.prUrl, 'https://github.com/acme/app/pull/21');
  });

  it('honors explicit prUrl clear when incoming card has a newer updatedAt and no comment PR URL', () => {
    const prev = makeState([
      makeCard({
        id: 'card_clear',
        prUrl: 'https://github.com/acme/app/pull/30',
        updatedAt: '2026-12-28T02:05:00.000Z',
      }),
    ]);
    const next = makeState([
      makeCard({
        id: 'card_clear',
        prUrl: undefined,
        updatedAt: '2026-12-28T02:06:00.000Z',
      }),
    ]);

    const merged = mergeBoardState(prev, next);
    assert.equal(merged.cards[0]?.prUrl, undefined);
  });

  it('preserves syncStatus across board state merges', () => {
    const syncStatus: SyncStatus = {
      enabled: true,
      intervalMs: 5000,
      status: 'ok',
      inFlight: false,
      lastStartedAt: '2026-12-28T02:05:00.000Z',
      lastCompletedAt: '2026-12-28T02:05:00.200Z',
      nextSyncAt: '2026-12-28T02:05:05.200Z',
      checkedRepos: 1,
      trackedPrCards: 1,
      untrackedPrReviewCards: 0,
      lastMergedCount: 0,
      lastMergedCardIds: [],
      errors: [],
    };
    const prev: BoardState = { ...makeState([makeCard()]), syncStatus };
    const nextWithoutSync = makeState([makeCard()]);
    assert.deepEqual(mergeBoardState(prev, nextWithoutSync).syncStatus, syncStatus);

    const nextSync: SyncStatus = { ...syncStatus, trackedPrCards: 2 };
    const nextWithSync: BoardState = { ...makeState([makeCard()]), syncStatus: nextSync };
    assert.deepEqual(mergeBoardState(prev, nextWithSync).syncStatus, nextSync);
  });
});

describe('Store PR URL persistence and startup hydration', () => {
  after(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('preserves prUrl across partial updates and undefined prUrl patches, and clears on null/empty', () => {
    const file = path.join(tempDir, 'update-safety.json');
    const localStore = new Store(file);
    const card = localStore.createCard({ title: 'Keep PR link', column: 'pr_review' });

    localStore.updateCard(card.id, { prUrl: 'https://github.com/acme/app/pull/44/files' });
    assert.equal(localStore.getCard(card.id)?.prUrl, 'https://github.com/acme/app/pull/44');

    // Undefined prUrl or unrelated field updates must NOT clear prUrl.
    localStore.updateCard(card.id, { column: 'done', prUrl: undefined });
    assert.equal(localStore.getCard(card.id)?.column, 'done');
    assert.equal(localStore.getCard(card.id)?.prUrl, 'https://github.com/acme/app/pull/44');

    localStore.updateCard(card.id, { title: 'Renamed card', agentStatus: 'idle' });
    assert.equal(localStore.getCard(card.id)?.prUrl, 'https://github.com/acme/app/pull/44');

    // Explicit null or empty string clears prUrl.
    localStore.updateCard(card.id, { prUrl: null });
    assert.equal(localStore.getCard(card.id)?.prUrl, undefined);

    localStore.updateCard(card.id, { prUrl: 'https://github.com/acme/app/pull/45' });
    localStore.updateCard(card.id, { prUrl: '   ' });
    assert.equal(localStore.getCard(card.id)?.prUrl, undefined);
  });

  it('hydrates missing prUrl from comments on disk load (even for done cards) and persists it', () => {
    const file = path.join(tempDir, 'hydrate-on-load.json');
    const initialState: BoardState = makeState([
      makeCard({
        id: 'card_done_missing_pr',
        column: 'done',
        prUrl: undefined,
        comments: [
          {
            id: 'c1',
            author: 'agent',
            text: 'All done!\nPR_URL: https://github.com/acme/app/pull/88/files',
            createdAt: '2026-12-28T02:00:00.000Z',
          },
        ],
      }),
      makeCard({
        id: 'card_with_pr',
        column: 'pr_review',
        prUrl: 'https://github.com/acme/app/pull/89/commits',
      }),
    ]);
    fs.writeFileSync(file, JSON.stringify(initialState, null, 2), 'utf8');

    const reloadedStore = new Store(file);
    assert.equal(
      reloadedStore.getCard('card_done_missing_pr')?.prUrl,
      'https://github.com/acme/app/pull/88',
    );
    assert.equal(
      reloadedStore.getCard('card_with_pr')?.prUrl,
      'https://github.com/acme/app/pull/89',
    );

    // Confirm hydrated URLs were persisted back to disk.
    const persisted = JSON.parse(fs.readFileSync(file, 'utf8')) as BoardState;
    assert.equal(
      persisted.cards.find((c) => c.id === 'card_done_missing_pr')?.prUrl,
      'https://github.com/acme/app/pull/88',
    );
    assert.equal(
      persisted.cards.find((c) => c.id === 'card_with_pr')?.prUrl,
      'https://github.com/acme/app/pull/89',
    );
  });
});
