import { Box, Text } from 'braid-design-system';
import {
  AlertTriangle,
  Clock,
  ExternalLink,
  FolderGit2,
  GitMerge,
  Link2,
  MessageSquare,
  RefreshCw,
  Square,
} from 'lucide-react';

import { getAgentProgressSummary } from '../../../shared/progress/progress';
import type { RepoColorTheme } from '../../../shared/repo-color/repo-color';
import type { Card } from '../../../shared/types';
import { useBoard } from '../../context/BoardContext/BoardContext';
import { useCardDrag } from '../../context/CardDragContext/CardDragContext';
import { useModals } from '../../context/ModalContext/ModalContext';
import {
  extractPrNumber,
  getPrStatusBadge,
  hasPrConflict,
  isCardMissingPrLink,
} from '../../pr-status/pr-status';
import {
  getAgentTaskModeLabel,
  getCardResolveConflictButtonState,
  getCardStatusBadge,
  isResolvingConflict,
} from '../../resolve-conflict/resolve-conflict';
import { cx } from '../../styles/cx';
import { CardKeyBadge } from '../CardKeyBadge/CardKeyBadge';

import * as baseStyles from '../../styles/base.css';
import * as progressStyles from '../AgentProgressPanel/AgentProgressPanel.css';
import * as cardStyles from './BoardCard.css';

interface BoardCardProps {
  card: Card;
  repoName?: string;
  repoColor?: RepoColorTheme;
}

export function BoardCard({ card, repoName, repoColor }: BoardCardProps) {
  const { nowMs, resolvingCardIds, resolveConflictFromCard, stopAgent } =
    useBoard();
  const { startDragCard } = useCardDrag();
  const { selectCard } = useModals();
  const resolvingFromCard = Boolean(resolvingCardIds[card.id]);
  const prNumber = extractPrNumber(card.prUrl);
  const missingPrLink = isCardMissingPrLink(card);
  const prStatusBadge = getPrStatusBadge(card.prStatus);
  const cardHasConflict = hasPrConflict(card);
  const statusBadge = getCardStatusBadge(card, {
    resolvingStarting: resolvingFromCard,
  });
  const cardResolveButton = getCardResolveConflictButtonState({
    card,
    isRequesting: resolvingFromCard,
  });
  const runningSummary =
    card.agentStatus === 'running' && card.agentProgress
      ? getAgentProgressSummary(card.agentProgress, card.agentStatus, nowMs)
      : null;

  const isConflictCard = cardHasConflict && !isResolvingConflict(card);
  const isCancelledCard = card.column === 'cancelled';
  const showRepoAccent = Boolean(
    repoColor && !isConflictCard && !isCancelledCard,
  );
  const cardBackground = isConflictCard
    ? 'criticalLight'
    : isCancelledCard
      ? 'neutralSoft'
      : 'surface';

  return (
    <div
      className={cardStyles.cardRepoAccentWrap}
      data-testid="card-repo-accent-wrap"
      data-repo-color={showRepoAccent ? repoColor?.id : undefined}
      style={
        showRepoAccent && repoColor
          ? {
              borderLeft: `3px solid ${repoColor.accent}`,
            }
          : undefined
      }
    >
      <Box
        background={cardBackground}
        borderRadius="large"
        boxShadow="borderNeutralLight"
        padding="small"
        className={[
          cardStyles.card,
          isConflictCard && cardStyles.cardConflict,
          isCancelledCard && cardStyles.cardCancelled,
        ]}
        data-testid="card"
        data-card-id={card.id}
        data-card-key={card.key}
        data-cancelled={isCancelledCard ? 'true' : undefined}
        data-conflict={isConflictCard ? 'true' : undefined}
        draggable
        onDragStart={() => startDragCard(card.id)}
        onClick={() => selectCard(card.id)}
      >
        <div className={cardStyles.cardHeaderRow}>
          <CardKeyBadge card={card} />
          {repoName && (
            <span
              className={cardStyles.cardRepoBadge}
              data-testid="card-repo-badge"
              data-repo-color={repoColor?.id}
              style={
                repoColor
                  ? {
                      backgroundColor: repoColor.background,
                      borderColor: repoColor.border,
                      color: repoColor.text,
                    }
                  : undefined
              }
              title={`Repository: ${repoName}`}
            >
              <FolderGit2 size={10} aria-hidden="true" />
              {repoName}
            </span>
          )}
        </div>
        <div className={cardStyles.cardTitle} data-testid="card-title">
          <Text size="small" weight="medium">
            {card.title}
          </Text>
        </div>
        {runningSummary && card.agentProgress && (
          <div
            className={cx(
              cardStyles.cardProgress,
              cardStyles.cardProgressHealth[
                runningSummary.health as keyof typeof cardStyles.cardProgressHealth
              ],
            )}
          >
            <div className={cardStyles.cardProgressRow}>
              <span className={cardStyles.cardProgressStatus}>
                <span
                  className={cx(
                    progressStyles.progressDot,
                    progressStyles.progressDotHealth[
                      runningSummary.health as keyof typeof progressStyles.progressDotHealth
                    ],
                  )}
                />
                <span>{runningSummary.phaseLabel}</span>
                {card.agentProgress.mode !== 'implement' && (
                  <span
                    className={cx(
                      cardStyles.cardModeTag,
                      progressStyles.runModeVariant[card.agentProgress.mode],
                    )}
                    data-testid="card-mode-tag"
                  >
                    {getAgentTaskModeLabel(card.agentProgress.mode)}
                  </span>
                )}
              </span>
              <span className={cardStyles.cardProgressTimer}>
                <Clock size={11} />
                {runningSummary.elapsedLabel}
              </span>
            </div>
            <div
              className={cardStyles.cardProgressActivity}
              title={card.agentProgress.currentActivity}
            >
              {card.agentProgress.currentActivity}
            </div>
            <div className={cardStyles.cardProgressSub}>
              {runningSummary.activityStatusText}
            </div>
          </div>
        )}
        <div className={cardStyles.cardMeta}>
          <span className={cardStyles.cardMetaLeft}>
            <span
              style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
            >
              <MessageSquare size={12} /> {card.comments.length}
            </span>
            {prNumber !== null && card.prUrl && (
              <a
                className={cx(
                  cardStyles.cardPrPill,
                  cardHasConflict && cardStyles.cardPrPillConflict,
                )}
                data-testid="card-pr-pill"
                href={card.prUrl}
                target="_blank"
                rel="noreferrer"
                onClick={(e) => e.stopPropagation()}
                title={`Open ${card.prUrl}`}
              >
                <ExternalLink size={10} /> PR #{prNumber}
              </a>
            )}
            {prStatusBadge && card.column !== 'cancelled' && (
              <span
                className={cx(
                  cardStyles.cardPrStatus,
                  cardStyles.cardPrStatusVariant[prStatusBadge.tone],
                )}
                data-testid="card-pr-status"
                data-tone={prStatusBadge.tone}
                title={prStatusBadge.title}
              >
                {prStatusBadge.tone === 'conflict' && (
                  <AlertTriangle size={10} aria-hidden="true" />
                )}
                {prStatusBadge.label}
              </span>
            )}
            {missingPrLink && (
              <span
                className={cardStyles.cardPrMissing}
                title="No GitHub PR URL linked — open card to attach a PR URL for merged PR auto-sync"
              >
                <Link2 size={10} /> No PR link
              </span>
            )}
          </span>
          <span className={cardStyles.cardStatusGroup}>
            {statusBadge && (
              <span
                className={cx(
                  cardStyles.statusPill,
                  cardStyles.statusVariant[statusBadge.variant],
                )}
                data-testid="card-status-pill"
                data-variant={statusBadge.variant}
              >
                {statusBadge.spinning && (
                  <RefreshCw size={10} className={baseStyles.spin} />
                )}
                {statusBadge.label}
              </span>
            )}
            {cardResolveButton.visible && (
              <button
                type="button"
                className={cx(
                  cardStyles.cardResolveBtn,
                  cardResolveButton.active && cardStyles.cardResolveBtnActive,
                )}
                data-testid="card-resolve-btn"
                disabled={cardResolveButton.disabled}
                title={cardResolveButton.title}
                aria-busy={cardResolveButton.active}
                onClick={(e) => {
                  e.stopPropagation();
                  void resolveConflictFromCard(card.id);
                }}
              >
                {cardResolveButton.active ? (
                  <RefreshCw
                    size={10}
                    className={baseStyles.spin}
                    aria-hidden="true"
                  />
                ) : (
                  <GitMerge size={10} aria-hidden="true" />
                )}
                {cardResolveButton.label}
              </button>
            )}
            {card.agentStatus === 'running' && (
              <button
                type="button"
                className={cardStyles.cardStopBtn}
                title="Kill running agent"
                onClick={(e) => {
                  e.stopPropagation();
                  void stopAgent(card.id);
                }}
              >
                <Square size={10} fill="currentColor" />
                Kill
              </button>
            )}
          </span>
        </div>
      </Box>
    </div>
  );
}
