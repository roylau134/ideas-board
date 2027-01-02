import {
  isPreImplementationColumn,
  isTerminalColumn,
  type Card,
  type PrLifecycleState,
  type PrMergeability,
  type PrReviewDecision,
} from '../../../shared/types.js';
import type { ParsedGithubPr, RemotePrInfo } from '../types.js';

const GITHUB_PR_URL_RE =
  /https?:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/pull\/(\d+)/i;
const GITHUB_PR_URL_GLOBAL_RE =
  /https?:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/pull\/(\d+)/gi;
const EXPLICIT_PR_URL_RE = /PR_URL:\s*(https?:\/\/github\.com\/[^\s)\]>'"]+)/gi;
const SHORTHAND_PR_NUMBER_RE = /\b(?:PR\s*#?|pull\/)(\d+)\b/gi;
const BRANCH_MENTION_RE =
  /(?:branch\s+`?([A-Za-z0-9._/-]+)`?|`((?:feat|fix|chore|docs|refactor|test|ci|build|perf|style)\/[A-Za-z0-9._/-]+)`)/gi;
const GITHUB_HTTPS_REMOTE_RE =
  /^https?:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/i;
const GITHUB_SSH_REMOTE_RE =
  /^(?:ssh:\/\/)?git@github\.com[:/]([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/i;
const OWNER_REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

export function matchesOwnerRepo(
  pr: ParsedGithubPr,
  expectedOwnerRepo?: string | null,
): boolean {
  const trimmed = expectedOwnerRepo?.trim();
  if (!trimmed || !OWNER_REPO_RE.test(trimmed)) return true;
  return `${pr.owner}/${pr.repo}`.toLowerCase() === trimmed.toLowerCase();
}

export function parseGithubPrUrl(rawUrl: string): ParsedGithubPr | null {
  const match = rawUrl.match(GITHUB_PR_URL_RE);
  if (!match) return null;
  const [, owner, repo, numStr] = match;
  const number = Number(numStr);
  if (!Number.isInteger(number) || number <= 0) return null;
  return {
    owner,
    repo,
    number,
    canonicalUrl: `https://github.com/${owner}/${repo}/pull/${number}`,
  };
}

export function extractExplicitPrUrl(text: string): string | undefined {
  const matches = Array.from(text.matchAll(EXPLICIT_PR_URL_RE));
  for (let i = matches.length - 1; i >= 0; i--) {
    const parsed = parseGithubPrUrl(matches[i][1]);
    if (parsed) return parsed.canonicalUrl;
  }
  return undefined;
}

export function extractAnyGithubPrUrl(text: string): string | undefined {
  const explicit = extractExplicitPrUrl(text);
  if (explicit) return explicit;
  const parsed = parseGithubPrUrl(text);
  return parsed?.canonicalUrl;
}

export function parseGithubRemoteUrl(remoteUrl: string): string | null {
  const trimmed = remoteUrl.trim();
  if (!trimmed) return null;
  const httpsMatch = trimmed.match(GITHUB_HTTPS_REMOTE_RE);
  if (httpsMatch) return `${httpsMatch[1]}/${httpsMatch[2]}`;
  const sshMatch = trimmed.match(GITHUB_SSH_REMOTE_RE);
  if (sshMatch) return `${sshMatch[1]}/${sshMatch[2]}`;
  return null;
}

export function extractMergedPrNumbersFromGitLog(
  logOutput: string,
): Set<number> {
  const merged = new Set<number>();
  for (const line of logOutput.split(/\r?\n/)) {
    const squashMatch = line.match(/\(#(\d+)\)\s*$/);
    if (squashMatch) {
      const num = Number(squashMatch[1]);
      if (Number.isInteger(num) && num > 0) merged.add(num);
    }
    const mergeMatch = line.match(/Merge pull request #(\d+)\b/i);
    if (mergeMatch) {
      const num = Number(mergeMatch[1]);
      if (Number.isInteger(num) && num > 0) merged.add(num);
    }
  }
  return merged;
}

export function extractBranchNames(card: Pick<Card, 'comments'>): string[] {
  const seen = new Set<string>();
  const branches: string[] = [];

  for (let i = card.comments.length - 1; i >= 0; i--) {
    if (card.comments[i].author !== 'agent') continue;
    const matches = Array.from(
      card.comments[i].text.matchAll(BRANCH_MENTION_RE),
    );
    for (let j = matches.length - 1; j >= 0; j--) {
      const raw = (matches[j][1] ?? matches[j][2] ?? '')
        .trim()
        .replace(/[.,:;!?]+$/, '');
      if (
        !raw ||
        raw.length < 3 ||
        raw === 'main' ||
        raw === 'master' ||
        raw === 'origin/main' ||
        raw === 'origin/master' ||
        !raw.includes('/')
      ) {
        continue;
      }
      if (!seen.has(raw)) {
        seen.add(raw);
        branches.push(raw);
      }
    }
  }

  return branches;
}

export function extractAllGithubPrUrls(text: string): string[] {
  const urls: string[] = [];
  for (const match of text.matchAll(GITHUB_PR_URL_GLOBAL_RE)) {
    const parsed = parseGithubPrUrl(match[0]);
    if (parsed) urls.push(parsed.canonicalUrl);
  }
  return urls;
}

export function extractReferencePrs(
  card: Pick<Card, 'description' | 'comments'>,
  defaultRepo?: string | null,
): Set<string> {
  const refs = new Set<string>();
  const validDefaultRepo =
    defaultRepo && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(defaultRepo)
      ? defaultRepo
      : null;

  const collectFromText = (text: string) => {
    if (!text) return;
    for (const url of extractAllGithubPrUrls(text)) {
      refs.add(url);
    }
    if (validDefaultRepo) {
      for (const match of text.matchAll(SHORTHAND_PR_NUMBER_RE)) {
        const num = Number(match[1]);
        if (Number.isInteger(num) && num > 0) {
          refs.add(`https://github.com/${validDefaultRepo}/pull/${num}`);
        }
      }
    }
  };

  collectFromText(card.description);
  for (const comment of card.comments) {
    if (comment.author !== 'user') continue;
    collectFromText(comment.text);
  }

  return refs;
}

export function extractPrUrl(
  card: Card,
  defaultRepo?: string | null,
): string | undefined {
  const trimmedDefaultRepo = defaultRepo?.trim();
  const validDefaultRepo =
    trimmedDefaultRepo && OWNER_REPO_RE.test(trimmedDefaultRepo)
      ? trimmedDefaultRepo
      : null;

  if (card.prUrl) {
    const parsed = parseGithubPrUrl(card.prUrl);
    if (parsed && matchesOwnerRepo(parsed, validDefaultRepo)) {
      return parsed.canonicalUrl;
    }
  }

  for (let i = card.comments.length - 1; i >= 0; i--) {
    const explicitMatches = Array.from(
      card.comments[i].text.matchAll(EXPLICIT_PR_URL_RE),
    );
    for (let j = explicitMatches.length - 1; j >= 0; j--) {
      const parsed = parseGithubPrUrl(explicitMatches[j][1]);
      if (parsed && matchesOwnerRepo(parsed, validDefaultRepo)) {
        return parsed.canonicalUrl;
      }
    }
  }

  const ignoredRefs = new Set(
    Array.from(extractReferencePrs(card, validDefaultRepo), (url) =>
      url.toLowerCase(),
    ),
  );

  for (let i = card.comments.length - 1; i >= 0; i--) {
    if (card.comments[i].author !== 'agent') continue;
    const urls = extractAllGithubPrUrls(card.comments[i].text);
    for (let j = urls.length - 1; j >= 0; j--) {
      const parsed = parseGithubPrUrl(urls[j]);
      if (
        parsed &&
        matchesOwnerRepo(parsed, validDefaultRepo) &&
        !ignoredRefs.has(urls[j].toLowerCase())
      ) {
        return urls[j];
      }
    }
  }

  if (validDefaultRepo) {
    for (let i = card.comments.length - 1; i >= 0; i--) {
      if (card.comments[i].author !== 'agent') continue;
      const textWithoutFullUrls = card.comments[i].text.replace(
        GITHUB_PR_URL_GLOBAL_RE,
        ' ',
      );
      const matches = Array.from(
        textWithoutFullUrls.matchAll(SHORTHAND_PR_NUMBER_RE),
      );
      for (let j = matches.length - 1; j >= 0; j--) {
        const num = Number(matches[j][1]);
        if (Number.isInteger(num) && num > 0) {
          const candidate = `https://github.com/${validDefaultRepo}/pull/${num}`;
          if (!ignoredRefs.has(candidate.toLowerCase())) {
            return candidate;
          }
        }
      }
    }
  }

  return undefined;
}

export function countPrTracking(
  cards: Card[],
  defaultRepo?: string | null | ((card: Card) => string | null | undefined),
): {
  trackedPrCards: number;
  untrackedPrReviewCards: number;
} {
  let trackedPrCards = 0;
  let untrackedPrReviewCards = 0;

  for (const card of cards) {
    if (isTerminalColumn(card.column) || isPreImplementationColumn(card.column))
      continue;
    const expectedRepo =
      typeof defaultRepo === 'function' ? defaultRepo(card) : defaultRepo;
    const url = extractPrUrl(card, expectedRepo);
    if (url) {
      trackedPrCards += 1;
    } else if (card.column === 'pr_review') {
      untrackedPrReviewCards += 1;
    }
  }

  return { trackedPrCards, untrackedPrReviewCards };
}

function normalizePrState(raw: Record<string, unknown>): PrLifecycleState {
  const state = typeof raw.state === 'string' ? raw.state.toUpperCase() : '';
  if (
    state === 'MERGED' ||
    (typeof raw.mergedAt === 'string' && raw.mergedAt.trim().length > 0)
  ) {
    return 'merged';
  }
  if (state === 'CLOSED') {
    return 'closed';
  }
  if (raw.isDraft) {
    return 'draft';
  }
  return 'open';
}

function normalizeMergeable(
  raw: unknown,
  rawMergeStateStatus?: unknown,
): PrMergeability | undefined {
  const mergeState =
    typeof rawMergeStateStatus === 'string'
      ? rawMergeStateStatus.toUpperCase()
      : '';
  if (mergeState === 'DIRTY') return 'conflicting';

  if (typeof raw !== 'string') return undefined;
  const upper = raw.toUpperCase();
  if (upper === 'MERGEABLE') return 'mergeable';
  if (upper === 'CONFLICTING') return 'conflicting';
  if (upper === 'UNKNOWN') return 'unknown';
  return undefined;
}

function normalizeReviewDecision(raw: unknown): PrReviewDecision | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  const upper = raw.toUpperCase();
  if (upper === 'APPROVED') return 'approved';
  if (upper === 'CHANGES_REQUESTED') return 'changes_requested';
  if (upper === 'REVIEW_REQUIRED') return 'review_required';
  return 'none';
}

export function parseRemotePrItem(item: unknown): RemotePrInfo | null {
  if (!item || typeof item !== 'object') return null;
  const rec = item as Record<string, unknown>;
  if (
    typeof rec.number !== 'number' ||
    !Number.isInteger(rec.number) ||
    rec.number <= 0
  ) {
    return null;
  }
  return {
    number: rec.number,
    state: normalizePrState(rec),
    url: typeof rec.url === 'string' ? rec.url : undefined,
    headRefName:
      typeof rec.headRefName === 'string' ? rec.headRefName : undefined,
    mergeable: normalizeMergeable(rec.mergeable, rec.mergeStateStatus),
    reviewDecision: normalizeReviewDecision(rec.reviewDecision),
  };
}
