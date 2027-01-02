import {
  useCallback,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';

import type { BoardState, Card, ColumnId } from '../../shared/types';
import {
  moveCardApi,
  resolveCardConflictApi,
  setAutoPickupApi,
  stopCardAgentApi,
  updateConfigApi,
} from '../api/boardApi';

interface UseBoardCardActionsOptions {
  stateVersionRef: MutableRefObject<number>;
  setState: Dispatch<SetStateAction<BoardState>>;
  setLastFetchError: Dispatch<SetStateAction<string | null>>;
  applyCardUpdate: (updated: Card) => void;
}

export const useBoardCardActions = ({
  stateVersionRef,
  setState,
  setLastFetchError,
  applyCardUpdate,
}: UseBoardCardActionsOptions) => {
  const [togglingPickup, setTogglingPickup] = useState(false);
  const [togglingPlanApproval, setTogglingPlanApproval] = useState(false);
  const [resolvingCardIds, setResolvingCardIds] = useState<
    Record<string, boolean>
  >({});
  const [cardActionError, setCardActionError] = useState<string | null>(null);

  const toggleAutoPickup = useCallback(
    async (nextPaused: boolean) => {
      setTogglingPickup(true);
      try {
        const result = await setAutoPickupApi(nextPaused);
        if (!result.ok) {
          setLastFetchError(result.error);
          return;
        }
        if (result.data.config) {
          stateVersionRef.current += 1;
          setState((prev) => ({ ...prev, config: result.data.config }));
        }
        setLastFetchError(null);
      } catch (err) {
        console.error(err);
        setLastFetchError(
          err instanceof Error
            ? err.message
            : 'Failed to update LLM pickup state',
        );
      } finally {
        setTogglingPickup(false);
      }
    },
    [setLastFetchError, setState, stateVersionRef],
  );

  const togglePlanApproval = useCallback(
    async (nextValue: boolean) => {
      setTogglingPlanApproval(true);
      try {
        const result = await updateConfigApi({
          requirePlanApproval: nextValue,
        });
        if (!result.ok) {
          setLastFetchError(result.error);
          return;
        }
        stateVersionRef.current += 1;
        setState((prev) => ({ ...prev, config: result.config }));
        setLastFetchError(null);
      } catch (err) {
        console.error(err);
        setLastFetchError(
          err instanceof Error
            ? err.message
            : 'Failed to update plan approval setting',
        );
      } finally {
        setTogglingPlanApproval(false);
      }
    },
    [setLastFetchError, setState, stateVersionRef],
  );

  const moveCard = useCallback(
    async (cardId: string, column: ColumnId) => {
      const updated = await moveCardApi(cardId, column);
      if (updated) {
        applyCardUpdate(updated);
      }
    },
    [applyCardUpdate],
  );

  const stopAgent = useCallback(async (cardId: string) => {
    await stopCardAgentApi(cardId);
  }, []);

  const resolveConflictFromCard = useCallback(
    async (cardId: string) => {
      setCardActionError(null);
      setResolvingCardIds((prev) => ({ ...prev, [cardId]: true }));
      try {
        const result = await resolveCardConflictApi(cardId);
        if (result.card) {
          applyCardUpdate(result.card);
        }
        if (!result.ok && result.error) {
          setCardActionError(result.error);
        }
      } catch {
        setCardActionError('Failed to start conflict resolution.');
      } finally {
        setResolvingCardIds((prev) => {
          if (!prev[cardId]) return prev;
          const next = { ...prev };
          delete next[cardId];
          return next;
        });
      }
    },
    [applyCardUpdate],
  );

  return {
    togglingPickup,
    togglingPlanApproval,
    resolvingCardIds,
    cardActionError,
    setCardActionError,
    toggleAutoPickup,
    togglePlanApproval,
    moveCard,
    stopAgent,
    resolveConflictFromCard,
  };
};
