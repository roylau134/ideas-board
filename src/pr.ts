const PR_URL_PATTERN =
  /https?:\/\/[^\s<>()"'`]+\/(?:pull|pull-requests|-\/merge_requests)\/\d+(?=[^\d]|$)/gi;

const TRAILING_PUNCTUATION = /[.,)\]>'"`;:]+$/;

export function normalizePrUrl(raw: string | undefined | null): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim().replace(TRAILING_PUNCTUATION, '');
  if (!trimmed) return undefined;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return undefined;
    }
    return parsed.toString();
  } catch {
    return undefined;
  }
}

export function extractPrUrl(text: string): string | undefined {
  if (!text) return undefined;
  PR_URL_PATTERN.lastIndex = 0;
  let lastValid: string | undefined;
  let match: RegExpExecArray | null;
  while ((match = PR_URL_PATTERN.exec(text)) !== null) {
    const normalized = normalizePrUrl(match[0]);
    if (normalized) {
      lastValid = normalized;
    }
  }
  return lastValid;
}

export function formatPrLabel(rawUrl: string): string {
  const normalized = normalizePrUrl(rawUrl);
  if (!normalized) return 'View PR';

  try {
    const { pathname } = new URL(normalized);
    const ghMatch = pathname.match(/\/pull\/(\d+)/);
    if (ghMatch) return `PR #${ghMatch[1]}`;

    const glMatch = pathname.match(/\/-\/merge_requests\/(\d+)/);
    if (glMatch) return `MR !${glMatch[1]}`;

    const bbMatch = pathname.match(/\/pull-requests\/(\d+)/);
    if (bbMatch) return `PR #${bbMatch[1]}`;
  } catch {
    // fall through
  }

  return 'View PR';
}
