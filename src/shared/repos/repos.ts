import { normalizeRepoColor } from '../repo-color/repo-color.js';
import type { Card, RepoConfig, RepoEntry } from '../types.js';

export const DEFAULT_REPO_ID = 'default';

export function createRepoId(): string {
  return `repo_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function deriveRepoName(
  repoPath: string | undefined,
  fallback = 'Default Repo',
): string {
  const trimmed = (repoPath ?? '').trim().replace(/[\\/]+$/, '');
  if (!trimmed) return fallback;
  const segments = trimmed.split(/[\\/]/).filter(Boolean);
  return segments[segments.length - 1] || fallback;
}

type RepoConfigSlice = Pick<
  RepoConfig,
  'repos' | 'defaultRepoId' | 'repoPath' | 'repoPrompt'
>;

export function getNormalizedRepos(config: RepoConfigSlice): {
  repos: RepoEntry[];
  defaultRepoId: string;
  defaultRepo: RepoEntry;
} {
  const rawRepos = Array.isArray(config.repos) ? config.repos : [];
  const seenIds = new Set<string>();
  const repos: RepoEntry[] = [];

  for (let i = 0; i < rawRepos.length; i += 1) {
    const raw = rawRepos[i];
    if (!raw || typeof raw !== 'object') continue;
    const baseId =
      typeof raw.id === 'string' && raw.id.trim()
        ? raw.id.trim()
        : `repo_${i + 1}`;
    let id = baseId;
    let suffix = 2;
    while (seenIds.has(id)) {
      id = `${baseId}_${suffix}`;
      suffix += 1;
    }
    seenIds.add(id);

    const repoPath = typeof raw.path === 'string' ? raw.path.trim() : '';
    const prompt = typeof raw.prompt === 'string' ? raw.prompt : '';
    const rawName = typeof raw.name === 'string' ? raw.name.trim() : '';
    const fallbackName =
      repos.length === 0 ? 'Default Repo' : `Repo ${repos.length + 1}`;
    const name = rawName || deriveRepoName(repoPath, fallbackName);
    const color = normalizeRepoColor(raw.color);

    repos.push({
      id,
      name,
      path: repoPath,
      prompt,
      ...(color ? { color } : {}),
    });
  }

  if (repos.length === 0) {
    const legacyPath =
      typeof config.repoPath === 'string' ? config.repoPath.trim() : '';
    const legacyPrompt =
      typeof config.repoPrompt === 'string' ? config.repoPrompt : '';
    const fallbackId =
      typeof config.defaultRepoId === 'string' && config.defaultRepoId.trim()
        ? config.defaultRepoId.trim()
        : DEFAULT_REPO_ID;
    repos.push({
      id: fallbackId,
      name: deriveRepoName(legacyPath, 'Default Repo'),
      path: legacyPath,
      prompt: legacyPrompt,
    });
  }

  const requestedDefaultId =
    typeof config.defaultRepoId === 'string' ? config.defaultRepoId.trim() : '';
  const defaultRepo =
    repos.find((r) => r.id === requestedDefaultId) ?? repos[0];

  return {
    repos,
    defaultRepoId: defaultRepo.id,
    defaultRepo,
  };
}

export function normalizeRepoConfig(config: RepoConfig): RepoConfig {
  const { repos, defaultRepoId, defaultRepo } = getNormalizedRepos(config);
  return {
    ...config,
    repos,
    defaultRepoId,
    repoPath: defaultRepo.path,
    repoPrompt: defaultRepo.prompt,
  };
}

export function resolveCardRepo(
  card: Pick<Card, 'repoId'> | undefined,
  config: RepoConfigSlice,
): RepoEntry {
  const { repos, defaultRepo } = getNormalizedRepos(config);
  const requestedId =
    typeof card?.repoId === 'string' ? card.repoId.trim() : '';
  if (requestedId) {
    const matched = repos.find((r) => r.id === requestedId);
    if (matched) return matched;
  }
  return defaultRepo;
}

export function filterCardsByRepo<T extends Pick<Card, 'repoId'>>(
  cards: T[],
  selectedRepoId: string,
  config: RepoConfigSlice,
): T[] {
  if (!selectedRepoId || selectedRepoId === 'all') {
    return cards;
  }
  return cards.filter(
    (card) => resolveCardRepo(card, config).id === selectedRepoId,
  );
}
