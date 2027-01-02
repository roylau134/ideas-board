import { useEffect, useRef, useState } from 'react';
import { Box, Heading } from 'braid-design-system';
import { Ban, RefreshCw, X } from 'lucide-react';
import { getCardAction, getCardCreditError } from '../../shared/credit-error';
import { canDraftPlanForCard } from '../../shared/plan';
import { getAgentProgressSummary } from '../../shared/progress';
import { COLUMNS, isTerminalColumn, type Card, type ColumnId, type RepoEntry, type SyncStatus } from '../../shared/types';
import { draftCardPlanApi, resolveCardConflictApi, triggerCardAgentApi } from '../api/boardApi';
import { formatCardSyncFeedback, hasPrConflict, type CardSyncFeedback, type CardSyncResultSummary } from '../pr-status';
import { getCardStatusBadge, getResolveConflictButtonState, getResolveConflictFeedbackState, isResolvingConflict } from '../resolve-conflict';
import { AgentProgressPanel } from './AgentProgressPanel';
import { CardCommentsSection } from './CardCommentsSection';
import { CardKeyBadge } from './CardKeyBadge';
import { CardModalFooter } from './CardModalFooter';
import { CardPlanSection } from './CardPlanSection';
import { CardPrSection } from './CardPrSection';
import { MarkdownRenderer } from './MarkdownRenderer';
import * as baseStyles from '../styles/base.css';
import * as cardStyles from '../styles/card.css';
import * as detailStyles from '../styles/card-detail.css';
import { cx } from '../styles/cx';
import * as modalStyles from '../styles/modal.css';
import { CardRepoField } from './RepoListEditor';

interface CardModalProps {
  card: Card;
  repos: RepoEntry[];
  defaultRepoId: string;
  onCardUpdated: (updated: Card) => void;
  onSyncStatusUpdated: (next: SyncStatus | undefined) => void;
  onClose: () => void;
}

export function CardModal({ card, repos, defaultRepoId, onCardUpdated, onSyncStatusUpdated, onClose }: CardModalProps) {
  const [prUrlDraft, setPrUrlDraft] = useState(card.prUrl ?? '');
  const [savingPrUrl, setSavingPrUrl] = useState(false);
  const [checkingPrStatus, setCheckingPrStatus] = useState(false);
  const [prSyncFeedback, setPrSyncFeedback] = useState<CardSyncFeedback | null>(null);
  const [resolving, setResolving] = useState(false);
  const [awaitingResolvePickup, setAwaitingResolvePickup] = useState(false);
  const [resolveTriggeredInSession, setResolveTriggeredInSession] = useState(() => isResolvingConflict(card));
  const [startingRun, setStartingRun] = useState(false);
  const [draftingPlan, setDraftingPlan] = useState(false);
  const [stoppingAgent, setStoppingAgent] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const commentsRef = useRef<HTMLDivElement | null>(null);
  const stepsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setActionError(null);
    setPrSyncFeedback(null);
    setCheckingPrStatus(false);
    setResolving(false);
    setAwaitingResolvePickup(false);
    setResolveTriggeredInSession(isResolvingConflict(card));
    setStartingRun(false);
    setDraftingPlan(false);
    setStoppingAgent(false);
  }, [card.id]);

  useEffect(() => {
    if (isResolvingConflict(card)) {
      setResolveTriggeredInSession(true);
    }
    if (card.agentStatus !== 'running' && card.agentStatus !== 'queued') {
      setStoppingAgent(false);
    }
  }, [card]);

  useEffect(() => {
    if (!awaitingResolvePickup) return;
    const reachedTerminalConflictState =
      card.agentProgress?.mode === 'resolve_conflict' &&
      (card.agentProgress.phase === 'completed' ||
        card.agentProgress.phase === 'stopped' ||
        card.agentProgress.phase === 'out_of_credit' ||
        card.agentProgress.phase === 'error');
    if (
      isResolvingConflict(card) ||
      card.agentStatus === 'running' ||
      card.agentStatus === 'queued' ||
      card.agentStatus === 'error' ||
      card.agentStatus === 'out_of_credit' ||
      reachedTerminalConflictState
    ) {
      setAwaitingResolvePickup(false);
    }
  }, [awaitingResolvePickup, card]);

  useEffect(() => {
    setPrUrlDraft(card.prUrl ?? '');
  }, [card.id, card.prUrl]);

  useEffect(() => {
    const intervalMs = card.agentStatus === 'running' ? 1000 : 60_000;
    setNow(new Date());
    const id = window.setInterval(() => setNow(new Date()), intervalMs);
    return () => window.clearInterval(id);
  }, [card.agentStatus]);

  useEffect(() => {
    if (card.agentStatus !== 'running') return;
    if (commentsRef.current) commentsRef.current.scrollTop = commentsRef.current.scrollHeight;
    if (stepsRef.current) stepsRef.current.scrollTop = stepsRef.current.scrollHeight;
  }, [card.agentStatus, card.updatedAt, card.comments.length]);

  const progressSummary = card.agentProgress
    ? getAgentProgressSummary(card.agentProgress, card.agentStatus, now.getTime())
    : null;

  const resolvingNow = isResolvingConflict(card);
  const headerStatusBadge = getCardStatusBadge(card, { resolvingStarting: resolving || awaitingResolvePickup });
  const resolveButton = getResolveConflictButtonState({ card, isRequesting: resolving, awaitingPickup: awaitingResolvePickup });
  const resolveFeedback = getResolveConflictFeedbackState({
    card,
    isRequesting: resolving,
    awaitingPickup: awaitingResolvePickup,
    triggeredInSession: resolveTriggeredInSession,
    actionError,
    nowMs: now.getTime(),
  });
  const cardHasConflict = hasPrConflict(card);
  const creditError = card.column === 'cancelled' ? null : getCardCreditError(card);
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
      const data = (await res.json().catch(() => ({}))) as CardSyncResultSummary & {
        error?: string;
        card?: Card;
        syncStatus?: SyncStatus;
      };
      if (!res.ok) {
        const message = data.error ?? `Failed to check PR status (${res.status}).`;
        setPrSyncFeedback({ tone: 'error', message });
        return;
      }
      const nextCard = data.card ?? card;
      if (data.card) onCardUpdated(data.card);
      if (data.syncStatus) onSyncStatusUpdated(data.syncStatus);
      setPrSyncFeedback(formatCardSyncFeedback(nextCard, data));
    } catch {
      setPrSyncFeedback({ tone: 'error', message: 'Failed to check PR status.' });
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
        !result.card ||
        (result.card.agentStatus !== 'running' && result.card.agentStatus !== 'queued')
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
    <div className={modalStyles.modalBackdrop} onClick={onClose}>
      <Box
        background="surface"
        borderRadius="xlarge"
        className={cx(modalStyles.modal, detailStyles.modalCardDetail)}
        data-testid="modal"
        data-modal="card-detail"
        onClick={(e) => e.stopPropagation()}
      >
        <div className={modalStyles.modalHeader} data-testid="modal-header">
          <div className={modalStyles.modalHeaderTitle}>
            <CardKeyBadge card={card} showCopyLink />
            <Heading level="4">{card.title}</Heading>
            {headerStatusBadge && (
              <span
                className={cx(cardStyles.statusPill, cardStyles.statusVariant[headerStatusBadge.variant])}
                data-testid="card-status-pill"
                data-variant={headerStatusBadge.variant}
              >
                {headerStatusBadge.spinning && <RefreshCw size={10} className={baseStyles.spin} />}
                {headerStatusBadge.label}
              </span>
            )}
          </div>
          <button type="button" className={baseStyles.btn} onClick={onClose} aria-label="Close card modal">
            <X size={15} />
          </button>
        </div>

        <div className={cx(modalStyles.modalBody, detailStyles.modalBodyCardDetail)}>
          <div className={detailStyles.cardDetailLayout}>
            <div className={detailStyles.cardDetailMain} data-testid="card-detail-main">
              <div className={modalStyles.field}>
                <label>Status Column</label>
                <div className={modalStyles.statusSelectRow}>
                  <select
                    className={modalStyles.select}
                    data-testid="status-select"
                    value={card.column}
                    onChange={(e) => void updateField({ column: e.target.value as ColumnId })}
                  >
                    {COLUMNS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                      </option>
                    ))}
                  </select>
                  {!isTerminalColumn(card.column) && (
                    <button
                      type="button"
                      className={cx(baseStyles.btn, baseStyles.btnMuted)}
                      onClick={() => void updateField({ column: 'cancelled' })}
                      title="Mark this card as Cancelled so it will not move forward"
                    >
                      <Ban size={14} />
                      Cancel Card
                    </button>
                  )}
                </div>
                {card.column === 'cancelled' && (
                  <div className={modalStyles.cancelledNotice} data-testid="cancelled-notice" role="status">
                    <Ban size={14} />
                    <span>
                      This card is <strong>Cancelled</strong> and will not move forward. Change its
                      status column above to reopen it.
                    </span>
                  </div>
                )}
              </div>

              <CardRepoField repos={repos} value={repos.some((r) => r.id === card.repoId) ? card.repoId! : defaultRepoId} disabled={card.agentStatus === 'running'} onChange={(repoId) => void updateField({ repoId })} />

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
                <div className={modalStyles.field}>
                  <label>Description</label>
                  <div className={detailStyles.cardDetailDescription}>
                    <MarkdownRenderer content={card.description} />
                  </div>
                </div>
              )}

              <CardPlanSection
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

            <div className={detailStyles.cardDetailComments} data-testid="card-detail-comments">
              <CardCommentsSection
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
          awaitingResolvePickup={awaitingResolvePickup}
          startingRun={startingRun}
          draftingPlan={draftingPlan}
          canDraftPlan={canDraftPlanForCard(card) && card.column !== 'plan_review'}
          stoppingAgent={stoppingAgent}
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
