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

export const matchesOwnerRepo = (
  pr: ParsedGithubPr,
  expectedOwnerRepo?: string | null,
): boolean => {
  const trimmed = expectedOwnerRepo?.trim();
  if (!trimmed || !OWNER_REPO_RE.test(trimmed)) return true;
  return `${pr.owner}/${pr.repo}`.toLowerCase() === trimmed.toLowerCase();
};

export const parseGithubPrUrl = (rawUrl: string): ParsedGithubPr | null => {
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
};

export const extractExplicitPrUrl = (text: string): string | undefined => {
  const matches = Array.from(text.matchAll(EXPLICIT_PR_URL_RE));
  return [...matches]
    .reverse()
    .map((m) => parseGithubPrUrl(m[1]))
    .find((parsed): parsed is ParsedGithubPr => parsed !== null)?.canonicalUrl;
};

export const extractAnyGithubPrUrl = (text: string): string | undefined => {
  const explicit = extractExplicitPrUrl(text);
  if (explicit) return explicit;
  const parsed = parseGithubPrUrl(text);
  return parsed?.canonicalUrl;
};

export const parseGithubRemoteUrl = (remoteUrl: string): string | null => {
  const trimmed = remoteUrl.trim();
  if (!trimmed) return null;
  const httpsMatch = trimmed.match(GITHUB_HTTPS_REMOTE_RE);
  if (httpsMatch) return `${httpsMatch[1]}/${httpsMatch[2]}`;
  const sshMatch = trimmed.match(GITHUB_SSH_REMOTE_RE);
  if (sshMatch) return `${sshMatch[1]}/${sshMatch[2]}`;
  return null;
};

export const extractMergedPrNumbersFromGitLog = (
  logOutput: string,
): Set<number> => {
  const merged = new Set<number>();
  logOutput.split(/\r?\n/).forEach((line) => {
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
  });
  return merged;
};

export const extractBranchNames = (card: Pick<Card, 'comments'>): string[] => {
  const seen = new Set<string>();
  const branches: string[] = [];

  [...card.comments].reverse().forEach((comment) => {
    if (comment.author === 'user') return;
    const matches = Array.from(comment.text.matchAll(BRANCH_MENTION_RE));
    [...matches].reverse().forEach((match) => {
      const raw = (match[1] ?? match[2] ?? '').trim().replace(/[.,:;!?]+$/, '');
      if (
        !raw ||
        raw.length < 3 ||
        raw === 'main' ||
        raw === 'master' ||
        raw === 'origin/main' ||
        raw === 'origin/master' ||
        !raw.includes('/')
      ) {
        return;
      }
      if (!seen.has(raw)) {
        seen.add(raw);
        branches.push(raw);
      }
    });
  });

  return branches;
};

export const extractAllGithubPrUrls = (text: string): string[] => {
  return Array.from(text.matchAll(GITHUB_PR_URL_GLOBAL_RE))
    .map((match) => parseGithubPrUrl(match[0]))
    .filter((parsed): parsed is ParsedGithubPr => parsed !== null)
    .map((parsed) => parsed.canonicalUrl);
};

export const extractReferencePrs = (
  card: Pick<Card, 'description' | 'comments'>,
  defaultRepo?: string | null,
): Set<string> => {
  const refs = new Set<string>();
  const validDefaultRepo =
    defaultRepo && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(defaultRepo)
      ? defaultRepo
      : null;

  const collectFromText = (text: string) => {
    if (!text) return;
    extractAllGithubPrUrls(text).forEach((url) => {
      refs.add(url);
    });
    if (validDefaultRepo) {
      Array.from(text.matchAll(SHORTHAND_PR_NUMBER_RE)).forEach((match) => {
        const num = Number(match[1]);
        if (Number.isInteger(num) && num > 0) {
          refs.add(`https://github.com/${validDefaultRepo}/pull/${num}`);
        }
      });
    }
  };

  collectFromText(card.description);
  card.comments.forEach((comment) => {
    if (comment.author !== 'user') return;
    collectFromText(comment.text);
  });

  return refs;
};

export const extractPrUrl = (
  card: Card,
  defaultRepo?: string | null,
): string | undefined => {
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

  const reversedComments = [...card.comments].reverse();

  const explicitUrl = reversedComments
    .flatMap((comment) =>
      [...Array.from(comment.text.matchAll(EXPLICIT_PR_URL_RE))].reverse(),
    )
    .map((m) => parseGithubPrUrl(m[1]))
    .find(
      (parsed): parsed is ParsedGithubPr =>
        parsed !== null && matchesOwnerRepo(parsed, validDefaultRepo),
    )?.canonicalUrl;
  if (explicitUrl) return explicitUrl;

  const ignoredRefs = new Set(
    Array.from(extractReferencePrs(card, validDefaultRepo), (url) =>
      url.toLowerCase(),
    ),
  );

  const nonUserComments = reversedComments.filter(
    (comment) => comment.author !== 'user',
  );

  const bareUrl = nonUserComments
    .flatMap((comment) => [...extractAllGithubPrUrls(comment.text)].reverse())
    .find((url) => {
      const parsed = parseGithubPrUrl(url);
      return (
        parsed !== null &&
        matchesOwnerRepo(parsed, validDefaultRepo) &&
        !ignoredRefs.has(url.toLowerCase())
      );
    });
  if (bareUrl) return bareUrl;

  if (validDefaultRepo) {
    const shorthandUrl = nonUserComments
      .flatMap((comment) => {
        const textWithoutFullUrls = comment.text.replace(
          GITHUB_PR_URL_GLOBAL_RE,
          ' ',
        );
        return [
          ...Array.from(textWithoutFullUrls.matchAll(SHORTHAND_PR_NUMBER_RE)),
        ].reverse();
      })
      .map((match) => Number(match[1]))
      .filter((num) => Number.isInteger(num) && num > 0)
      .map((num) => `https://github.com/${validDefaultRepo}/pull/${num}`)
      .find((candidate) => !ignoredRefs.has(candidate.toLowerCase()));
    if (shorthandUrl) return shorthandUrl;
  }

  return undefined;
};

export const countPrTracking = (
  cards: Card[],
  defaultRepo?: string | null | ((card: Card) => string | null | undefined),
): {
  trackedPrCards: number;
  untrackedPrReviewCards: number;
} => {
  let trackedPrCards = 0;
  let untrackedPrReviewCards = 0;

  cards.forEach((card) => {
    if (isTerminalColumn(card.column) || isPreImplementationColumn(card.column))
      return;
    const expectedRepo =
      typeof defaultRepo === 'function' ? defaultRepo(card) : defaultRepo;
    const url = extractPrUrl(card, expectedRepo);
    if (url) {
      trackedPrCards += 1;
    } else if (card.column === 'pr_review') {
      untrackedPrReviewCards += 1;
    }
  });

  return { trackedPrCards, untrackedPrReviewCards };
};

const normalizePrState = (raw: Record<string, unknown>): PrLifecycleState => {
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
};

const normalizeMergeable = (
  raw: unknown,
  rawMergeStateStatus?: unknown,
): PrMergeability | undefined => {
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
};

const normalizeReviewDecision = (
  raw: unknown,
): PrReviewDecision | undefined => {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  const upper = raw.toUpperCase();
  if (upper === 'APPROVED') return 'approved';
  if (upper === 'CHANGES_REQUESTED') return 'changes_requested';
  if (upper === 'REVIEW_REQUIRED') return 'review_required';
  return 'none';
};

export const parseRemotePrItem = (item: unknown): RemotePrInfo | null => {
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
};
