import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import {
  findCardByRef,
  parseCardRefFromLocation,
} from '../../../shared/card-key/card-key';
import type { Card } from '../../../shared/types';
import { useBoard } from '../BoardContext/BoardContext';

export interface ModalContextValue {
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
}

const ModalContext = createContext<ModalContextValue | null>(null);

export const ModalProvider = ({ children }: { children: ReactNode }) => {
  const { state } = useBoard();
  const [selectedCardRef, setSelectedCardRef] = useState<string | null>(() =>
    typeof window !== 'undefined'
      ? parseCardRefFromLocation(window.location)
      : null,
  );
  const [showSettings, setShowSettings] = useState(false);
  const [showNewCard, setShowNewCard] = useState(false);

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

  const value = useMemo<ModalContextValue>(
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
    ],
  );

  return (
    <ModalContext.Provider value={value}>{children}</ModalContext.Provider>
  );
};

export const useModals = (): ModalContextValue => {
  const ctx = useContext(ModalContext);
  if (!ctx) {
    throw new Error('useModals must be used within a ModalProvider');
  }
  return ctx;
};
