import type { Card } from '../types.js';

export const DEFAULT_CARD_KEY_PREFIX = 'IDEA';

/**
 * Normalize a JIRA-style project prefix (e.g. "idea" -> "IDEA", "my-app!" -> "MYAPP").
 * Falls back to DEFAULT_CARD_KEY_PREFIX when empty or invalid.
 */
export const normalizeCardKeyPrefix = (value: unknown): string => {
  if (typeof value !== 'string') return DEFAULT_CARD_KEY_PREFIX;
  const cleaned = value
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 10);
  if (!cleaned || !/^[A-Z]/.test(cleaned)) {
    return DEFAULT_CARD_KEY_PREFIX;
  }
  return cleaned;
};

/**
 * Format a JIRA-style card key from prefix and positive integer number.
 */
export const formatCardKey = (prefix: string, num: number): string => {
  const safePrefix = normalizeCardKeyPrefix(prefix);
  const safeNum = Number.isFinite(num) && num >= 1 ? Math.floor(num) : 1;
  return `${safePrefix}-${safeNum}`;
};

/**
 * Extract the trailing positive integer from a card key (e.g. "IDEA-42" -> 42).
 * Returns null if the string is not a valid "<PREFIX>-<NUMBER>" key.
 */
export const parseCardKeyNumber = (
  key: string | undefined | null,
): number | null => {
  if (typeof key !== 'string') return null;
  const match = key.trim().match(/^[A-Za-z][A-Za-z0-9]{0,9}-(\d+)$/);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isSafeInteger(num) && num >= 1 ? num : null;
};

/**
 * Find a card by internal `id` or case-insensitive JIRA `key` (e.g. "IDEA-1" / "idea-1").
 */
export const findCardByRef = <T extends Pick<Card, 'id' | 'key'>>(
  cards: readonly T[],
  ref: string | null | undefined,
): T | undefined => {
  if (!ref) return undefined;
  const trimmed = ref.trim();
  if (!trimmed) return undefined;
  const upper = trimmed.toUpperCase();
  return cards.find(
    (c) => c.id === trimmed || (c.key && c.key.toUpperCase() === upper),
  );
};

/**
 * Extract a card reference (key or id) from a browser URL's search params or pathname.
 * Supports `/?card=IDEA-1` and `/card/IDEA-1` (or `/cards/IDEA-1`).
 */
export const parseCardRefFromLocation = (
  locationLike: Pick<Location, 'pathname' | 'search'>,
): string | null => {
  const params = new URLSearchParams(locationLike.search);
  const fromQuery = params.get('card')?.trim();
  if (fromQuery) return fromQuery;

  const pathMatch = locationLike.pathname.match(/^\/cards?\/([^/]+)\/?$/i);
  if (pathMatch?.[1]) {
    try {
      return decodeURIComponent(pathMatch[1]).trim() || null;
    } catch {
      return pathMatch[1].trim() || null;
    }
  }
  return null;
};

/**
 * Build a shareable deep-link URL for a card using its JIRA key (falling back to id).
 */
export const buildCardShareUrl = (
  card: Pick<Card, 'id' | 'key'>,
  origin: string,
): string => {
  const ref = card.key || card.id;
  const base = origin.replace(/\/+$/, '');
  return `${base}/?card=${encodeURIComponent(ref)}`;
};
