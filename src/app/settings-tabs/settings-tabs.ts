export type SettingsTabId = 'repositories' | 'agent' | 'workflow';

export interface SettingsTabDefinition {
  id: SettingsTabId;
  label: string;
}

export const DEFAULT_SETTINGS_TAB: SettingsTabId = 'repositories';

export const SETTINGS_TABS: readonly SettingsTabDefinition[] = [
  { id: 'repositories', label: 'Repositories' },
  { id: 'agent', label: 'Agent & CLI' },
  { id: 'workflow', label: 'Workflow & Board' },
] as const;

export const getRepositoriesTabLabel = (repoCount: number): string => {
  const safeCount = Math.max(0, Math.floor(repoCount));
  return `Repositories (${safeCount})`;
};

export const getInitialExpandedRepoIds = (
  repos: readonly { id: string }[],
  defaultRepoId: string,
): string[] => {
  if (repos.length === 0) return [];
  if (repos.length === 1) return [repos[0].id];
  const hasDefault = repos.some((repo) => repo.id === defaultRepoId);
  return [hasDefault ? defaultRepoId : repos[0].id];
};

export const isRepoExpanded = (
  repoId: string,
  expandedRepoIds: readonly string[],
  totalRepos: number,
): boolean => {
  if (totalRepos <= 1) return true;
  return expandedRepoIds.includes(repoId);
};

export const toggleRepoExpanded = (
  expandedRepoIds: readonly string[],
  repoId: string,
): string[] => {
  if (expandedRepoIds.includes(repoId)) {
    return expandedRepoIds.filter((id) => id !== repoId);
  }
  return [...expandedRepoIds, repoId];
};

export const reconcileExpandedRepoIds = (
  expandedRepoIds: readonly string[],
  repos: readonly { id: string }[],
  addedRepoId?: string,
): string[] => {
  if (repos.length === 0) return [];
  if (repos.length === 1) return [repos[0].id];
  const validIds = new Set(repos.map((repo) => repo.id));
  const next = expandedRepoIds.filter((id) => validIds.has(id));
  if (addedRepoId && validIds.has(addedRepoId) && !next.includes(addedRepoId)) {
    next.push(addedRepoId);
  }
  return next;
};
