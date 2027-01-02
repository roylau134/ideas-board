import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import {
  filterCardsByRepo,
  getNormalizedRepos,
} from '../../../shared/repos/repos';
import {
  normalizeMaxConcurrentCards,
  type Card,
  type RepoEntry,
} from '../../../shared/types';
import { useBoardSync } from '../../hooks/useBoardSync';

export type BoardContextValue = ReturnType<typeof useBoardSync> & {
  runningCount: number;
  maxConcurrentCards: number;
  repos: RepoEntry[];
  defaultRepoId: string;
  selectedRepoFilter: string;
  setSelectedRepoFilter: (repoId: string) => void;
  visibleCards: Card[];
};

const BoardContext = createContext<BoardContextValue | null>(null);

export const BoardProvider = ({ children }: { children: ReactNode }) => {
  const boardSync = useBoardSync();
  const [rawRepoFilter, setSelectedRepoFilter] = useState<string>('all');

  const { repos, defaultRepoId } = useMemo(
    () => getNormalizedRepos(boardSync.state.config),
    [boardSync.state.config],
  );
  const selectedRepoFilter =
    rawRepoFilter !== 'all' && repos.some((r) => r.id === rawRepoFilter)
      ? rawRepoFilter
      : 'all';
  const visibleCards = useMemo(
    () =>
      filterCardsByRepo(
        boardSync.state.cards,
        selectedRepoFilter,
        boardSync.state.config,
      ),
    [boardSync.state.cards, selectedRepoFilter, boardSync.state.config],
  );

  const runningCount = useMemo(
    () =>
      boardSync.state.cards.filter((c) => c.agentStatus === 'running').length,
    [boardSync.state.cards],
  );
  const maxConcurrentCards = normalizeMaxConcurrentCards(
    boardSync.state.config.maxConcurrentCards,
  );

  const value = useMemo<BoardContextValue>(
    () => ({
      ...boardSync,
      runningCount,
      maxConcurrentCards,
      repos,
      defaultRepoId,
      selectedRepoFilter,
      setSelectedRepoFilter,
      visibleCards,
    }),
    [
      boardSync,
      runningCount,
      maxConcurrentCards,
      repos,
      defaultRepoId,
      selectedRepoFilter,
      visibleCards,
    ],
  );

  return (
    <BoardContext.Provider value={value}>{children}</BoardContext.Provider>
  );
};

export const useBoard = (): BoardContextValue => {
  const ctx = useContext(BoardContext);
  if (!ctx) {
    throw new Error('useBoard must be used within a BoardProvider');
  }
  return ctx;
};
