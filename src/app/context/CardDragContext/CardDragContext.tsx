import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import type { ColumnId } from '../../../shared/types';
import { useBoard } from '../BoardContext/BoardContext';

export interface CardDragContextValue {
  draggedCardId: string | null;
  startDragCard: (cardId: string) => void;
  dropCardOnColumn: (columnId: ColumnId) => void;
  clearDragCard: () => void;
}

const CardDragContext = createContext<CardDragContextValue | null>(null);

export const CardDragProvider = ({ children }: { children: ReactNode }) => {
  const { moveCard } = useBoard();
  const [draggedCardId, setDraggedCardId] = useState<string | null>(null);

  const startDragCard = useCallback(
    (cardId: string) => setDraggedCardId(cardId),
    [],
  );
  const clearDragCard = useCallback(() => setDraggedCardId(null), []);

  const dropCardOnColumn = useCallback(
    (columnId: ColumnId) => {
      if (!draggedCardId) return;
      void moveCard(draggedCardId, columnId);
      setDraggedCardId(null);
    },
    [draggedCardId, moveCard],
  );

  const value = useMemo<CardDragContextValue>(
    () => ({
      draggedCardId,
      startDragCard,
      dropCardOnColumn,
      clearDragCard,
    }),
    [draggedCardId, startDragCard, dropCardOnColumn, clearDragCard],
  );

  return (
    <CardDragContext.Provider value={value}>
      {children}
    </CardDragContext.Provider>
  );
};

export const useCardDrag = (): CardDragContextValue => {
  const ctx = useContext(CardDragContext);
  if (!ctx) {
    throw new Error('useCardDrag must be used within a CardDragProvider');
  }
  return ctx;
};
