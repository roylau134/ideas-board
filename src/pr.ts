import type { BoardState, Card } from './types.js';

const GITHUB_PR_URL_RE = /https?:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/pull\/(\d+)/i;
const PR_URL_PATTERN =
  /https?:\/\/[^\s<>()"'`]+\/(?:pull|pull-requests|-\/merge_requests)\/(\d+)(?=[^\d]|$)/gi;
const EXPLICIT_PR_URL_RE = /PR_URL:\s*(https?:\/\/[^\s<>()"'`]+)/gi;
const TRAILING_PUNCTUATION_RE = /[.,)\]>'"`;:]+$/;

export interface ParsedGithubPr {
  owner: string;
  repo: string;
  number: number;
  canonicalUrl: string;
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

export function normalizePrUrl(raw: string | undefined | null): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim().replace(TRAILING_PUNCTUATION_RE, '');
  if (!trimmed) return undefined;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return undefined;
    }
    if (parsed.hostname.toLowerCase() === 'github.com') {
      const gh = parseGithubPrUrl(trimmed);
      if (gh) return gh.canonicalUrl;
    }
    return parsed.toString();
  } catch {
    return undefined;
  }
}

function isSupportedPrUrl(rawUrl: string): boolean {
  const normalized = normalizePrUrl(rawUrl);
  if (!normalized) return false;
  try {
    const { pathname } = new URL(normalized);
    const match = pathname.match(/\/(?:pull|pull-requests|-\/merge_requests)\/(\d+)(?:\/|$)/i);
    if (!match) return false;
    const num = Number(match[1]);
    return Number.isInteger(num) && num > 0;
  } catch {
    return false;
  }
}

export function extractExplicitPrUrl(text: string): string | undefined {
  if (!text) return undefined;
  EXPLICIT_PR_URL_RE.lastIndex = 0;
  let lastValid: string | undefined;
  let match: RegExpExecArray | null;
  while ((match = EXPLICIT_PR_URL_RE.exec(text)) !== null) {
    const candidate = normalizePrUrl(match[1]);
    if (candidate && isSupportedPrUrl(candidate)) {
      lastValid = candidate;
    }
  }
  return lastValid;
}

export function extractPrUrlFromText(text: string): string | undefined {
  if (!text) return undefined;

  const explicit = extractExplicitPrUrl(text);
  if (explicit) return explicit;

  PR_URL_PATTERN.lastIndex = 0;
  let lastValid: string | undefined;
  let match: RegExpExecArray | null;
  while ((match = PR_URL_PATTERN.exec(text)) !== null) {
    const num = Number(match[1]);
    if (!Number.isInteger(num) || num <= 0) continue;
    const candidate = normalizePrUrl(match[0]);
    if (candidate) {
      lastValid = candidate;
    }
  }
  return lastValid;
}

export function resolveCardPrUrl(card: Pick<Card, 'prUrl' | 'comments'>): string | undefined {
  const direct = normalizePrUrl(card.prUrl);
  if (direct) return direct;

  const comments = Array.isArray(card.comments) ? card.comments : [];

  for (let i = comments.length - 1; i >= 0; i--) {
    const explicit = extractExplicitPrUrl(comments[i].text);
    if (explicit) return explicit;
  }

  for (let i = comments.length - 1; i >= 0; i--) {
    if (comments[i].author !== 'agent') continue;
    const url = extractPrUrlFromText(comments[i].text);
    if (url) return url;
  }

  return undefined;
}

export function formatPrLabel(rawUrl: string): string {
  const normalized = normalizePrUrl(rawUrl);
  if (!normalized) return 'View PR';

  try {
    const { pathname } = new URL(normalized);
    const ghMatch = pathname.match(/\/pull\/(\d+)/i);
    if (ghMatch) return `PR #${ghMatch[1]}`;

    const glMatch = pathname.match(/\/-\/merge_requests\/(\d+)/i);
    if (glMatch) return `MR !${glMatch[1]}`;

    const bbMatch = pathname.match(/\/pull-requests\/(\d+)/i);
    if (bbMatch) return `PR #${bbMatch[1]}`;
  } catch {
    // fall through
  }

  return 'View PR';
}

export interface CardPrBadge {
  href: string;
  label: string;
  title: string;
  ariaLabel: string;
  isGithub: boolean;
}

export function getCardPrBadge(card: Pick<Card, 'prUrl' | 'comments'>): CardPrBadge | null {
  const href = resolveCardPrUrl(card);
  if (!href) return null;
  const label = formatPrLabel(href);
  return {
    href,
    label,
    title: `Check ${label} — ${href}`,
    ariaLabel: `Check ${label} in new tab`,
    isGithub: parseGithubPrUrl(href) !== null,
  };
}

export function mergeBoardState(prev: BoardState, next: BoardState): BoardState {
  const prevById = new Map(prev.cards.map((card) => [card.id, card]));

  const cards = next.cards.map((nextCard) => {
    const prevCard = prevById.get(nextCard.id);
    const prevTime = prevCard ? Date.parse(prevCard.updatedAt) : Number.NaN;
    const nextTime = Date.parse(nextCard.updatedAt);

    if (
      prevCard &&
      Number.isFinite(prevTime) &&
      Number.isFinite(nextTime) &&
      prevTime > nextTime
    ) {
      return prevCard;
    }

    const resolvedNextPr = resolveCardPrUrl(nextCard);
    if (resolvedNextPr) {
      return nextCard.prUrl === resolvedNextPr
        ? nextCard
        : { ...nextCard, prUrl: resolvedNextPr };
    }

    if (
      prevCard?.prUrl &&
      Number.isFinite(prevTime) &&
      Number.isFinite(nextTime) &&
      prevTime === nextTime
    ) {
      return { ...nextCard, prUrl: prevCard.prUrl };
    }

    return nextCard;
  });

  return {
    config: next.config,
    cards,
    ...(next.syncStatus !== undefined
      ? { syncStatus: next.syncStatus }
      : prev.syncStatus !== undefined
        ? { syncStatus: prev.syncStatus }
        : {}),
  };
}
