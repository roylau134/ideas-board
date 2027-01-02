import type { RepoEntry } from '../types.js';

export interface RepoColorTheme {
  id: string;
  label: string;
  accent: string;
  background: string;
  border: string;
  text: string;
  isCustom: boolean;
}

export interface RepoColorPreset extends RepoColorTheme {
  id: RepoColorPresetId;
  isCustom: false;
}

export const REPO_COLOR_PALETTE = [
  {
    id: 'blue',
    label: 'Blue',
    accent: '#2563eb',
    background: '#eff6ff',
    border: '#bfdbfe',
    text: '#1d4ed8',
    isCustom: false,
  },
  {
    id: 'emerald',
    label: 'Emerald',
    accent: '#059669',
    background: '#ecfdf5',
    border: '#a7f3d0',
    text: '#047857',
    isCustom: false,
  },
  {
    id: 'violet',
    label: 'Violet',
    accent: '#7c3aed',
    background: '#f5f3ff',
    border: '#ddd6fe',
    text: '#6d28d9',
    isCustom: false,
  },
  {
    id: 'amber',
    label: 'Amber',
    accent: '#d97706',
    background: '#fffbeb',
    border: '#fde68a',
    text: '#b45309',
    isCustom: false,
  },
  {
    id: 'rose',
    label: 'Rose',
    accent: '#e11d48',
    background: '#fff1f2',
    border: '#fecdd3',
    text: '#be123c',
    isCustom: false,
  },
  {
    id: 'teal',
    label: 'Teal',
    accent: '#0d9488',
    background: '#f0fdfa',
    border: '#99f6e4',
    text: '#0f766e',
    isCustom: false,
  },
  {
    id: 'indigo',
    label: 'Indigo',
    accent: '#4f46e5',
    background: '#eef2ff',
    border: '#c7d2fe',
    text: '#4338ca',
    isCustom: false,
  },
  {
    id: 'cyan',
    label: 'Cyan',
    accent: '#0891b2',
    background: '#ecfeff',
    border: '#a5f3fc',
    text: '#0e7490',
    isCustom: false,
  },
] as const;

export type RepoColorPresetId = (typeof REPO_COLOR_PALETTE)[number]['id'];

const PRESET_BY_ID = new Map<string, RepoColorPreset>(
  REPO_COLOR_PALETTE.map((preset) => [preset.id, preset]),
);

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/;

export const normalizeRepoColor = (raw: unknown): string | undefined => {
  if (typeof raw !== 'string') return undefined;
  const normalized = raw.trim().toLowerCase();
  if (!normalized) return undefined;
  if (PRESET_BY_ID.has(normalized)) return normalized;
  if (HEX_COLOR_RE.test(normalized)) return normalized;
  return undefined;
};

export const isPresetRepoColor = (
  value: string | undefined,
): value is RepoColorPresetId => {
  return typeof value === 'string' && PRESET_BY_ID.has(value);
};

export const hashRepoId = (repoId: string): number => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < repoId.length; i += 1) {
    hash ^= repoId.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
};

const parseHexRgb = (hex: string): [number, number, number] => {
  const r = Number.parseInt(hex.slice(1, 3), 16);
  const g = Number.parseInt(hex.slice(3, 5), 16);
  const b = Number.parseInt(hex.slice(5, 7), 16);
  return [r, g, b];
};

const toHexRgb = (r: number, g: number, b: number): string => {
  const clamp = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, '0');
  return `#${clamp(r)}${clamp(g)}${clamp(b)}`;
};

const mixWithWhite = (hex: string, colorWeight: number): string => {
  const [r, g, b] = parseHexRgb(hex);
  const whiteWeight = 1 - colorWeight;
  return toHexRgb(
    r * colorWeight + 255 * whiteWeight,
    g * colorWeight + 255 * whiteWeight,
    b * colorWeight + 255 * whiteWeight,
  );
};

const relativeLuminance = (r: number, g: number, b: number): number => {
  const toLinear = (channel: number) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
};

const deriveReadableTextColor = (hex: string): string => {
  let [r, g, b] = parseHexRgb(hex);
  // Darken iteratively until relative luminance is <= 0.16 so text has strong
  // contrast against the soft light tinted badge background.
  for (let i = 0; i < 12 && relativeLuminance(r, g, b) > 0.16; i += 1) {
    r *= 0.8;
    g *= 0.8;
    b *= 0.8;
  }
  return toHexRgb(r, g, b);
};

export const getRepoColorTheme = (
  color: string | undefined,
  fallbackRepoId = 'default',
): RepoColorTheme => {
  const normalized = normalizeRepoColor(color);
  if (normalized) {
    const preset = PRESET_BY_ID.get(normalized);
    if (preset) return preset;
    return {
      id: normalized,
      label: normalized.toUpperCase(),
      accent: normalized,
      background: mixWithWhite(normalized, 0.12),
      border: mixWithWhite(normalized, 0.32),
      text: deriveReadableTextColor(normalized),
      isCustom: true,
    };
  }
  const index = hashRepoId(fallbackRepoId) % REPO_COLOR_PALETTE.length;
  return REPO_COLOR_PALETTE[index];
};

export const resolveRepoColorMap = (
  repos: ReadonlyArray<Pick<RepoEntry, 'id' | 'color'>>,
): Map<string, RepoColorTheme> => {
  const result = new Map<string, RepoColorTheme>();
  const usedPresetIds = new Set<string>();

  // Pass 1: reserve explicit overrides first so auto-colored repos avoid them.
  for (const repo of repos) {
    const normalized = normalizeRepoColor(repo.color);
    if (!normalized) continue;
    const theme = getRepoColorTheme(normalized, repo.id);
    result.set(repo.id, theme);
    if (!theme.isCustom) {
      usedPresetIds.add(theme.id);
    }
  }

  // Pass 2: assign deterministic auto colors with sibling collision avoidance.
  for (const repo of repos) {
    if (result.has(repo.id)) continue;
    const startIndex = hashRepoId(repo.id) % REPO_COLOR_PALETTE.length;
    let chosen: RepoColorPreset = REPO_COLOR_PALETTE[startIndex];
    for (let offset = 0; offset < REPO_COLOR_PALETTE.length; offset += 1) {
      const candidate =
        REPO_COLOR_PALETTE[(startIndex + offset) % REPO_COLOR_PALETTE.length];
      if (!usedPresetIds.has(candidate.id)) {
        chosen = candidate;
        break;
      }
    }
    usedPresetIds.add(chosen.id);
    result.set(repo.id, chosen);
  }

  return result;
};
