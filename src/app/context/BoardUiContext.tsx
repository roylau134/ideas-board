import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { findCardByRef, parseCardRefFromLocation } from '../../shared/card-key';
import type { Card, ColumnId } from '../../shared/types';
import { useBoardState } from './BoardStateContext';

export interface BoardUiContextValue {
  selectedCardRef: string | null;
  selectedCard: Card | null;
  selectCard: (cardId: string) => void;
  closeCard: () => void;
  showSettings: boolean;
  openSettings: () => void;
  closeSettings: () => void;
  showNewCard: boolean;
  openNewCard: () => void;
  closeNewCard: () => void;
  draggedCardId: string | null;
  startDragCard: (cardId: string) => void;
  dropCardOnColumn: (columnId: ColumnId) => void;
  clearDragCard: () => void;
}

const BoardUiContext = createContext<BoardUiContextValue | null>(null);

export function BoardUiProvider({ children }: { children: ReactNode }) {
  const { state, moveCard } = useBoardState();
  const [selectedCardRef, setSelectedCardRef] = useState<string | null>(() =>
    typeof window !== 'undefined' ? parseCardRefFromLocation(window.location) : null,
  );
  const [showSettings, setShowSettings] = useState(false);
  const [showNewCard, setShowNewCard] = useState(false);
  const [draggedCardId, setDraggedCardId] = useState<string | null>(null);

  useEffect(() => {
    const onPopState = () => {
      setSelectedCardRef(parseCardRefFromLocation(window.location));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const selectedCard = useMemo(
    () => findCardByRef(state.cards, selectedCardRef) ?? null,
    [state.cards, selectedCardRef],
  );

  const selectCard = useCallback(
    (cardId: string) => {
      const card = findCardByRef(state.cards, cardId);
      const ref = card?.key ?? cardId;
      setSelectedCardRef(ref);
      const nextUrl = `/?card=${encodeURIComponent(ref)}`;
      if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
        window.history.pushState({ cardRef: ref }, '', nextUrl);
      }
    },
    [state.cards],
  );

  const closeCard = useCallback(() => {
    setSelectedCardRef(null);
    if (window.location.pathname !== '/' || window.location.search) {
      window.history.pushState({}, '', '/');
    }
  }, []);

  const openSettings = useCallback(() => setShowSettings(true), []);
  const closeSettings = useCallback(() => setShowSettings(false), []);
  const openNewCard = useCallback(() => setShowNewCard(true), []);
  const closeNewCard = useCallback(() => setShowNewCard(false), []);
  const startDragCard = useCallback((cardId: string) => setDraggedCardId(cardId), []);
  const clearDragCard = useCallback(() => setDraggedCardId(null), []);

  const dropCardOnColumn = useCallback(
    (columnId: ColumnId) => {
      if (!draggedCardId) return;
      void moveCard(draggedCardId, columnId);
      setDraggedCardId(null);
    },
    [draggedCardId, moveCard],
  );

  const value = useMemo<BoardUiContextValue>(
    () => ({
      selectedCardRef,
      selectedCard,
      selectCard,
      closeCard,
      showSettings,
      openSettings,
      closeSettings,
      showNewCard,
      openNewCard,
      closeNewCard,
      draggedCardId,
      startDragCard,
      dropCardOnColumn,
      clearDragCard,
    }),
    [
      selectedCardRef,
      selectedCard,
      selectCard,
      closeCard,
      showSettings,
      openSettings,
      closeSettings,
      showNewCard,
      openNewCard,
      closeNewCard,
      draggedCardId,
      startDragCard,
      dropCardOnColumn,
      clearDragCard,
    ],
  );

  return (
    <BoardUiContext.Provider value={value}>{children}</BoardUiContext.Provider>
  );
}

export function useBoardUi(): BoardUiContextValue {
  const ctx = useContext(BoardUiContext);
  if (!ctx) {
    throw new Error('useBoardUi must be used within a BoardUiProvider');
  }
  return ctx;
}
