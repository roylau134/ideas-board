import {
  Box,
  Button,
  Dropdown,
  Heading,
  Inline,
  Stack,
  Strong,
  Text,
} from 'braid-design-system';
import { Ban, RefreshCw, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import {
  getCardAction,
  getCardCreditError,
} from '../../../shared/credit-error/credit-error';
import { canDraftPlanForCard } from '../../../shared/plan/plan';
import { getAgentProgressSummary } from '../../../shared/progress/progress';
import {
  COLUMNS,
  isTerminalColumn,
  type Card,
  type ColumnId,
} from '../../../shared/types';
import { draftCardPlanApi, triggerCardAgentApi } from '../../api/boardApi';
import { useBoard } from '../../context/BoardContext/BoardContext';
import { useModals } from '../../context/ModalContext/ModalContext';
import { hasPrConflict } from '../../pr-status/pr-status';
import {
  getCardStatusBadge,
  getResolveConflictButtonState,
  getResolveConflictFeedbackState,
  isResolvingConflict,
} from '../../resolve-conflict/resolve-conflict';
import { cx } from '../../styles/cx';
import { AgentProgressPanel } from '../AgentProgressPanel/AgentProgressPanel';
import { CardCommentsSection } from '../CardCommentsSection/CardCommentsSection';
import { CardKeyBadge } from '../CardKeyBadge/CardKeyBadge';
import { CardModalFooter } from '../CardModalFooter/CardModalFooter';
import { CardPlanSection } from '../CardPlanSection/CardPlanSection';
import { CardPrSection } from '../CardPrSection/CardPrSection';
import { MarkdownRenderer } from '../MarkdownRenderer/MarkdownRenderer';
import { CardRepoField } from '../RepoListEditor/RepoListEditor';

import { useCardModalActions } from './useCardModalActions';

import * as baseStyles from '../../styles/base.css';
import * as modalStyles from '../../styles/modal.css';
import * as cardStyles from '../BoardCard/BoardCard.css';
import * as detailStyles from './CardModal.css';

export function CardModal({ card }: { card: Card }) {
  const {
    repos,
    defaultRepoId,
    applyCardUpdate: onCardUpdated,
    applySyncStatus: onSyncStatusUpdated,
  } = useBoard();
  const { closeCard: onClose } = useModals();
  const [now, setNow] = useState(() => new Date());
  const commentsRef = useRef<HTMLDivElement | null>(null);
  const stepsRef = useRef<HTMLDivElement | null>(null);
  const {
    prUrlDraft,
    setPrUrlDraft,
    savingPrUrl,
    checkingPrStatus,
    prSyncFeedback,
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
  } = useCardModalActions({
    card,
    onCardUpdated,
    onSyncStatusUpdated,
    onClose,
  });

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

  return (
    <Box className={modalStyles.modalBackdrop} onClick={onClose}>
      <Box
        background="surface"
        borderRadius="xlarge"
        className={[modalStyles.modal, detailStyles.modalCardDetail]}
        data-testid="modal"
        data-modal="card-detail"
        onClick={(e) => e.stopPropagation()}
      >
        <Box className={modalStyles.modalHeader} data-testid="modal-header">
          <Inline space="small" alignY="center">
            <CardKeyBadge card={card} showCopyLink />
            <Heading level="4">{card.title}</Heading>
            {headerStatusBadge && (
              <Box
                component="span"
                className={cx(
                  cardStyles.statusPill,
                  cardStyles.statusVariant[headerStatusBadge.variant],
                )}
                data-testid="card-status-pill"
                data-variant={headerStatusBadge.variant}
              >
                {headerStatusBadge.spinning && (
                  <RefreshCw size={10} className={baseStyles.spin} />
                )}
                {headerStatusBadge.label}
              </Box>
            )}
          </Inline>
          <Button
            type="button"
            size="small"
            variant="transparent"
            onClick={onClose}
            aria-label="Close card modal"
          >
            <X size={15} />
          </Button>
        </Box>

        <Box
          className={cx(
            modalStyles.modalBody,
            detailStyles.modalBodyCardDetail,
          )}
        >
          <Box className={detailStyles.cardDetailLayout}>
            <Box
              className={detailStyles.cardDetailMain}
              data-testid="card-detail-main"
            >
              <Stack space="xsmall">
                <Inline space="small" alignY="bottom">
                  <Dropdown
                    id="card-status-column"
                    label="Status Column"
                    data={{ testid: 'status-select' }}
                    value={card.column}
                    onChange={(e) =>
                      void updateField({
                        column: e.currentTarget.value as ColumnId,
                      })
                    }
                  >
                    {COLUMNS.map((c) => (
                      <Box component="option" key={c.id} value={c.id}>
                        {c.title}
                      </Box>
                    ))}
                  </Dropdown>
                  {!isTerminalColumn(card.column) && (
                    <Button
                      type="button"
                      size="small"
                      variant="soft"
                      onClick={() => void updateField({ column: 'cancelled' })}
                    >
                      <Box
                        component="span"
                        className={baseStyles.braidBtnInner}
                      >
                        <Ban size={14} />
                        Cancel Card
                      </Box>
                    </Button>
                  )}
                </Inline>
                {card.column === 'cancelled' && (
                  <Box
                    className={detailStyles.cancelledNotice}
                    data-testid="cancelled-notice"
                    role="status"
                  >
                    <Inline space="xsmall" alignY="center">
                      <Ban size={14} />
                      <Text size="small">
                        This card is <Strong>Cancelled</Strong> and will not
                        move forward. Change its status column above to reopen
                        it.
                      </Text>
                    </Inline>
                  </Box>
                )}
              </Stack>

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
                <Stack space="xsmall">
                  <Text size="small" weight="medium">
                    Description
                  </Text>
                  <Box className={detailStyles.cardDetailDescription}>
                    <MarkdownRenderer content={card.description} />
                  </Box>
                </Stack>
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
            </Box>

            <Box
              className={detailStyles.cardDetailComments}
              data-testid="card-detail-comments"
            >
              <CardCommentsSection
                card={card}
                now={now}
                commentsRef={commentsRef}
                onCardUpdated={onCardUpdated}
                onActionError={setActionError}
              />
            </Box>
          </Box>
        </Box>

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
                : primaryAction.endpoint === 'approve-plan'
                  ? 'Failed to approve plan.'
                  : 'Failed to start agent.',
            )
          }
        />
      </Box>
    </Box>
  );
}
