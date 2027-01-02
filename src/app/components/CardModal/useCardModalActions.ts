import { useState, type FormEvent } from 'react';

import type { Card, SyncStatus } from '../../../shared/types';
import { resolveCardConflictApi } from '../../api/boardApi';
import {
  formatCardSyncFeedback,
  type CardSyncFeedback,
  type CardSyncResultSummary,
} from '../../pr-status/pr-status';
import { isResolvingConflict } from '../../resolve-conflict/resolve-conflict';

interface UseCardModalActionsParams {
  card: Card;
  onCardUpdated: (card: Card) => void;
  onSyncStatusUpdated: (syncStatus: SyncStatus) => void;
  onClose: () => void;
}

export const useCardModalActions = ({
  card,
  onCardUpdated,
  onSyncStatusUpdated,
  onClose,
}: UseCardModalActionsParams) => {
  const [prUrlDraft, setPrUrlDraft] = useState(card.prUrl ?? '');
  const [prevPrUrl, setPrevPrUrl] = useState(card.prUrl ?? '');
  const [savingPrUrl, setSavingPrUrl] = useState(false);
  const [checkingPrStatus, setCheckingPrStatus] = useState(false);
  const [prSyncFeedback, setPrSyncFeedback] = useState<CardSyncFeedback | null>(
    null,
  );
  const [resolving, setResolving] = useState(false);
  const [awaitingResolvePickup, setAwaitingResolvePickup] = useState(false);
  const [resolveTriggeredInSession, setResolveTriggeredInSession] = useState(
    () => isResolvingConflict(card),
  );
  const [startingRun, setStartingRun] = useState(false);
  const [draftingPlan, setDraftingPlan] = useState(false);
  const [stoppingAgent, setStoppingAgent] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  if ((card.prUrl ?? '') !== prevPrUrl) {
    setPrevPrUrl(card.prUrl ?? '');
    setPrUrlDraft(card.prUrl ?? '');
  }

  const isAwaitingResolvePickup =
    awaitingResolvePickup &&
    !isResolvingConflict(card) &&
    !['running', 'queued', 'error', 'out_of_credit'].includes(
      card.agentStatus ?? '',
    ) &&
    !(
      card.agentProgress?.mode === 'resolve_conflict' &&
      ['completed', 'stopped', 'out_of_credit', 'error'].includes(
        card.agentProgress.phase,
      )
    );
  const effectiveResolveTriggered =
    resolveTriggeredInSession || isResolvingConflict(card);
  const effectiveStoppingAgent =
    stoppingAgent &&
    (card.agentStatus === 'running' || card.agentStatus === 'queued');

  const updateField = async (patch: Partial<Card>) => {
    const res = await fetch(`/api/cards/${card.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (res.ok) onCardUpdated((await res.json()) as Card);
  };

  const savePrUrl = async (e: FormEvent) => {
    e.preventDefault();
    setSavingPrUrl(true);
    setPrSyncFeedback(null);
    try {
      await updateField({ prUrl: prUrlDraft.trim() });
    } finally {
      setSavingPrUrl(false);
    }
  };

  const checkPrStatusNow = async () => {
    setActionError(null);
    setPrSyncFeedback(null);
    setCheckingPrStatus(true);
    try {
      const res = await fetch(`/api/cards/${card.id}/sync`, { method: 'POST' });
      const data = (await res
        .json()
        .catch(() => ({}))) as CardSyncResultSummary & {
        error?: string;
        card?: Card;
        syncStatus?: SyncStatus;
      };
      if (!res.ok) {
        const message =
          data.error ?? `Failed to check PR status (${res.status}).`;
        setPrSyncFeedback({ tone: 'error', message });
        return;
      }
      const nextCard = data.card ?? card;
      if (data.card) onCardUpdated(data.card);
      if (data.syncStatus) onSyncStatusUpdated(data.syncStatus);
      setPrSyncFeedback(formatCardSyncFeedback(nextCard, data));
    } catch {
      setPrSyncFeedback({
        tone: 'error',
        message: 'Failed to check PR status.',
      });
    } finally {
      setCheckingPrStatus(false);
    }
  };

  const runAgentTrigger = async (
    action: () => Promise<{ ok: boolean; error?: string; card?: Card }>,
    setBusy: (busy: boolean) => void,
    fallbackError: string,
  ) => {
    setActionError(null);
    setResolveTriggeredInSession(false);
    setBusy(true);
    try {
      const result = await action();
      if (result.card) onCardUpdated(result.card);
      if (!result.ok && result.error) setActionError(result.error);
    } catch {
      setActionError(fallbackError);
    } finally {
      setBusy(false);
    }
  };

  const stopNow = async () => {
    setActionError(null);
    setStoppingAgent(true);
    try {
      const res = await fetch(`/api/cards/${card.id}/stop`, { method: 'POST' });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setActionError(data.error ?? `Failed to stop agent (${res.status}).`);
        setStoppingAgent(false);
      }
    } catch {
      setActionError('Failed to stop agent.');
      setStoppingAgent(false);
    }
  };

  const resolveConflict = async () => {
    setActionError(null);
    setResolving(true);
    setResolveTriggeredInSession(true);
    try {
      const result = await resolveCardConflictApi(card.id);
      if (result.card) onCardUpdated(result.card);
      if (!result.ok) {
        setAwaitingResolvePickup(false);
        setResolveTriggeredInSession(false);
        setActionError(result.error ?? 'Failed to start conflict resolution.');
      } else if (
        !result.card ||
        (result.card.agentStatus !== 'running' &&
          result.card.agentStatus !== 'queued')
      ) {
        setAwaitingResolvePickup(true);
      }
    } catch {
      setAwaitingResolvePickup(false);
      setResolveTriggeredInSession(false);
      setActionError('Failed to start conflict resolution.');
    } finally {
      setResolving(false);
    }
  };

  const deleteCard = async () => {
    await fetch(`/api/cards/${card.id}`, { method: 'DELETE' });
    onClose();
  };

  return {
    prUrlDraft,
    setPrUrlDraft,
    savingPrUrl,
    checkingPrStatus,
    prSyncFeedback,
    setPrSyncFeedback,
    resolving,
    isAwaitingResolvePickup,
    effectiveResolveTriggered,
    startingRun,
    setStartingRun,
    draftingPlan,
    setDraftingPlan,
    effectiveStoppingAgent,
    actionError,
    setActionError,
    updateField,
    savePrUrl,
    checkPrStatusNow,
    runAgentTrigger,
    stopNow,
    resolveConflict,
    deleteCard,
  };
};
