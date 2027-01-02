import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { normalizeMaxConcurrentCards } from '../../shared/types';
import { useBoardSync } from '../hooks/useBoardSync';

export type BoardStateContextValue = ReturnType<typeof useBoardSync> & {
  runningCount: number;
  maxConcurrentCards: number;
};

const BoardStateContext = createContext<BoardStateContextValue | null>(null);

export function BoardStateProvider({ children }: { children: ReactNode }) {
  const boardSync = useBoardSync();
  const runningCount = useMemo(
    () => boardSync.state.cards.filter((c) => c.agentStatus === 'running').length,
    [boardSync.state.cards],
  );
  const maxConcurrentCards = normalizeMaxConcurrentCards(
    boardSync.state.config.maxConcurrentCards,
  );

  const value = useMemo<BoardStateContextValue>(
    () => ({
      ...boardSync,
      runningCount,
      maxConcurrentCards,
    }),
    [boardSync, runningCount, maxConcurrentCards],
  );

  return (
    <BoardStateContext.Provider value={value}>
      {children}
    </BoardStateContext.Provider>
  );
}

export function useBoardState(): BoardStateContextValue {
  const ctx = useContext(BoardStateContext);
  if (!ctx) {
    throw new Error('useBoardState must be used within a BoardStateProvider');
  }
  return ctx;
}
