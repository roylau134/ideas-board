import { Box } from 'braid-design-system';
import { useEffect, useRef, useState } from 'react';

import {
  getCardAction,
  getCardCreditError,
} from '../../shared/credit-error/credit-error';
import { canDraftPlanForCard } from '../../shared/plan/plan';
import { getAgentProgressSummary } from '../../shared/progress/progress';
import type { Card, SyncStatus } from '../../shared/types';
import {
  draftCardPlanApi,
  resolveCardConflictApi,
  triggerCardAgentApi,
} from '../api/boardApi';
import { useBoard } from '../context/BoardContext/BoardContext';
import { useModals } from '../context/ModalContext/ModalContext';
import {
  formatCardSyncFeedback,
  hasPrConflict,
  type CardSyncFeedback,
  type CardSyncResultSummary,
} from '../pr-status/pr-status';
import {
  getCardStatusBadge,
  getResolveConflictButtonState,
  getResolveConflictFeedbackState,
  isResolvingConflict,
} from '../resolve-conflict/resolve-conflict';

import { AgentProgressPanel } from './AgentProgressPanel';
import { CardCommentsSection } from './CardCommentsSection';
import { CardModalFooter } from './CardModalFooter';
import { CardModalHeader } from './CardModalHeader';
import { CardPlanSection } from './CardPlanSection';
import { CardPrSection } from './CardPrSection';
import { CardStatusColumnField } from './CardStatusColumnField';
import { MarkdownRenderer } from './MarkdownRenderer';
import { CardRepoField } from './RepoListEditor';

export function CardModal({ card }: { card: Card }) {
  const {
    repos,
    defaultRepoId,
    applyCardUpdate: onCardUpdated,
    applySyncStatus: onSyncStatusUpdated,
  } = useBoard();
  const { closeCard: onClose } = useModals();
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
  const [now, setNow] = useState(() => new Date());
  const commentsRef = useRef<HTMLDivElement | null>(null);
  const stepsRef = useRef<HTMLDivElement | null>(null);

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

  useEffect(() => {
    const intervalMs = card.agentStatus === 'running' ? 1000 : 60_000;
    const id = window.setInterval(() => setNow(new Date()), intervalMs);
    return () => window.clearInterval(id);
  }, [card.agentStatus]);

  useEffect(() => {
    if (card.agentStatus !== 'running') return;
    if (commentsRef.current)
      commentsRef.current.scrollTop = commentsRef.current.scrollHeight;
    if (stepsRef.current)
      stepsRef.current.scrollTop = stepsRef.current.scrollHeight;
  }, [card.agentStatus, card.updatedAt, card.comments.length]);

  const progressSummary = card.agentProgress
    ? getAgentProgressSummary(
        card.agentProgress,
        card.agentStatus,
        now.getTime(),
      )
    : null;

  const resolvingNow = isResolvingConflict(card);
  const headerStatusBadge = getCardStatusBadge(card, {
    resolvingStarting: resolving || isAwaitingResolvePickup,
  });
  const resolveButton = getResolveConflictButtonState({
    card,
    isRequesting: resolving,
    awaitingPickup: isAwaitingResolvePickup,
  });
  const resolveFeedback = getResolveConflictFeedbackState({
    card,
    isRequesting: resolving,
    awaitingPickup: isAwaitingResolvePickup,
    triggeredInSession: effectiveResolveTriggered,
    actionError,
    nowMs: now.getTime(),
  });
  const cardHasConflict = hasPrConflict(card);
  const creditError =
    card.column === 'cancelled' ? null : getCardCreditError(card);
  const primaryAction = getCardAction(card);

  async function updateField(patch: Partial<Card>) {
    const res = await fetch(`/api/cards/${card.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (res.ok) onCardUpdated((await res.json()) as Card);
  }

  async function savePrUrl(e: React.FormEvent) {
    e.preventDefault();
    setSavingPrUrl(true);
    setPrSyncFeedback(null);
    try {
      await updateField({ prUrl: prUrlDraft.trim() });
    } finally {
      setSavingPrUrl(false);
    }
  }

  async function checkPrStatusNow() {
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
        setPrSyncFeedback({
          tone: 'error',
          message: data.error ?? `Failed to check PR status (${res.status}).`,
        });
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
  }

  async function runAgentTrigger(
    action: () => Promise<{ ok: boolean; error?: string; card?: Card }>,
    setBusy: (busy: boolean) => void,
    fallbackError: string,
  ) {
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
  }

  async function stopNow() {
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
  }

  async function resolveConflict() {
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
        result.card?.agentStatus !== 'running' &&
        result.card?.agentStatus !== 'queued'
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
  }

  async function deleteCard() {
    await fetch(`/api/cards/${card.id}`, { method: 'DELETE' });
    onClose();
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <Box
        background="surface"
        borderRadius="xlarge"
        className="modal modal-card-detail"
        onClick={(e) => e.stopPropagation()}
      >
        <CardModalHeader
          card={card}
          headerStatusBadge={headerStatusBadge}
          onClose={onClose}
        />

        <div className="modal-body modal-body-card-detail">
          <div className="card-detail-layout">
            <div className="card-detail-main">
              <CardStatusColumnField
                column={card.column}
                onChangeColumn={(column) => void updateField({ column })}
              />

              <CardRepoField
                repos={repos}
                value={
                  repos.some((r) => r.id === card.repoId)
                    ? card.repoId!
                    : defaultRepoId
                }
                disabled={card.agentStatus === 'running'}
                onChange={(repoId) => void updateField({ repoId })}
              />

              <CardPrSection
                card={card}
                prUrlDraft={prUrlDraft}
                onChangePrUrlDraft={setPrUrlDraft}
                savingPrUrl={savingPrUrl}
                checkingPrStatus={checkingPrStatus}
                prSyncFeedback={prSyncFeedback}
                onSavePrUrl={savePrUrl}
                onCheckPrStatus={() => void checkPrStatusNow()}
              />

              {card.description && (
                <div className="field">
                  <label>Description</label>
                  <div className="card-detail-description">
                    <MarkdownRenderer content={card.description} />
                  </div>
                </div>
              )}

              <CardPlanSection
                key={card.id}
                card={card}
                onCardUpdated={onCardUpdated}
                onActionError={setActionError}
              />

              {card.agentProgress && progressSummary && (
                <AgentProgressPanel
                  agentStatus={card.agentStatus}
                  progress={card.agentProgress}
                  summary={progressSummary}
                  stepsRef={stepsRef}
                />
              )}
            </div>

            <div className="card-detail-comments">
              <CardCommentsSection
                key={card.id}
                card={card}
                now={now}
                commentsRef={commentsRef}
                onCardUpdated={onCardUpdated}
                onActionError={setActionError}
              />
            </div>
          </div>
        </div>

        <CardModalFooter
          column={card.column}
          agentStatus={card.agentStatus}
          cardHasConflict={cardHasConflict}
          creditError={creditError}
          primaryAction={primaryAction}
          resolvingNow={resolvingNow}
          resolving={resolving}
          awaitingResolvePickup={isAwaitingResolvePickup}
          startingRun={startingRun}
          draftingPlan={draftingPlan}
          canDraftPlan={
            canDraftPlanForCard(card) && card.column !== 'plan_review'
          }
          stoppingAgent={effectiveStoppingAgent}
          resolveButton={resolveButton}
          resolveFeedback={resolveFeedback}
          onDelete={() => void deleteCard()}
          onStop={() => void stopNow()}
          onDraftPlan={() =>
            void runAgentTrigger(
              () => draftCardPlanApi(card.id),
              setDraftingPlan,
              'Failed to start planning.',
            )
          }
          onResolveConflict={() => void resolveConflict()}
          onRunPrimaryAction={() =>
            void runAgentTrigger(
              () => triggerCardAgentApi(card.id, primaryAction.endpoint),
              setStartingRun,
              primaryAction.endpoint === 'continue'
                ? 'Failed to continue agent.'
                : 'Failed to start agent.',
            )
          }
        />
      </Box>
    </div>
  );
}
