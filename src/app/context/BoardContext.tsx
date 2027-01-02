import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { normalizeMaxConcurrentCards } from '../../shared/types';
import { useBoardSync } from '../hooks/useBoardSync';

export type BoardContextValue = ReturnType<typeof useBoardSync> & {
  runningCount: number;
  maxConcurrentCards: number;
};

const BoardContext = createContext<BoardContextValue | null>(null);

export function BoardProvider({ children }: { children: ReactNode }) {
  const boardSync = useBoardSync();
  const runningCount = useMemo(
    () => boardSync.state.cards.filter((c) => c.agentStatus === 'running').length,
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
    }),
    [boardSync, runningCount, maxConcurrentCards],
  );

  return <BoardContext.Provider value={value}>{children}</BoardContext.Provider>;
}

export function useBoard(): BoardContextValue {
  const ctx = useContext(BoardContext);
  if (!ctx) {
    throw new Error('useBoard must be used within a BoardProvider');
  }
  return ctx;
}
