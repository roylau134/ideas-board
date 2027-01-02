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

import { getAgentProgressSummary } from '../../shared/progress/progress';
import type { RepoColorTheme } from '../../shared/repo-color/repo-color';
import type { Card } from '../../shared/types';
import { useBoard } from '../context/BoardContext/BoardContext';
import { useCardDrag } from '../context/CardDragContext/CardDragContext';
import { useModals } from '../context/ModalContext/ModalContext';
import {
  extractPrNumber,
  getPrStatusBadge,
  hasPrConflict,
  isCardMissingPrLink,
} from '../pr-status/pr-status';
import {
  getAgentTaskModeLabel,
  getCardResolveConflictButtonState,
  getCardStatusBadge,
  isResolvingConflict,
} from '../resolve-conflict/resolve-conflict';

import { CardKeyBadge } from './CardKeyBadge';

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
      className="card-repo-accent-wrap"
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
        className={`card ${isConflictCard ? 'card-conflict' : ''} ${isCancelledCard ? 'card-cancelled' : ''}`}
        draggable
        onDragStart={() => startDragCard(card.id)}
        onClick={() => selectCard(card.id)}
      >
        <div className="card-header-row">
          <CardKeyBadge card={card} />
          {repoName && (
            <span
              className="card-repo-badge"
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
        <div className="card-title">
          <Text size="small" weight="medium">
            {card.title}
          </Text>
        </div>
        {runningSummary && card.agentProgress && (
          <div
            className={`card-progress card-progress-${runningSummary.health}`}
          >
            <div className="card-progress-row">
              <span className="card-progress-status">
                <span
                  className={`progress-dot progress-dot-${runningSummary.health}`}
                />
                <span>{runningSummary.phaseLabel}</span>
                {card.agentProgress.mode !== 'implement' && (
                  <span
                    className={`card-mode-tag card-mode-${card.agentProgress.mode}`}
                  >
                    {getAgentTaskModeLabel(card.agentProgress.mode)}
                  </span>
                )}
              </span>
              <span className="card-progress-timer">
                <Clock size={11} />
                {runningSummary.elapsedLabel}
              </span>
            </div>
            <div
              className="card-progress-activity"
              title={card.agentProgress.currentActivity}
            >
              {card.agentProgress.currentActivity}
            </div>
            <div className="card-progress-sub">
              {runningSummary.activityStatusText}
            </div>
          </div>
        )}
        <div className="card-meta">
          <span className="card-meta-left">
            <span
              style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
            >
              <MessageSquare size={12} /> {card.comments.length}
            </span>
            {prNumber !== null && card.prUrl && (
              <a
                className={`card-pr-pill ${cardHasConflict ? 'card-pr-pill-conflict' : ''}`}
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
                className={`card-pr-status card-pr-status-${prStatusBadge.tone}`}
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
                className="card-pr-missing"
                title="No GitHub PR URL linked — open card to attach a PR URL for merged PR auto-sync"
              >
                <Link2 size={10} /> No PR link
              </span>
            )}
          </span>
          <span className="card-status-group">
            {statusBadge && (
              <span className={`status-pill status-${statusBadge.variant}`}>
                {statusBadge.spinning && (
                  <RefreshCw size={10} className="spin" />
                )}
                {statusBadge.label}
              </span>
            )}
            {cardResolveButton.visible && (
              <button
                type="button"
                className={`card-resolve-btn ${cardResolveButton.active ? 'card-resolve-btn-active' : ''}`}
                disabled={cardResolveButton.disabled}
                title={cardResolveButton.title}
                aria-busy={cardResolveButton.active}
                onClick={(e) => {
                  e.stopPropagation();
                  void resolveConflictFromCard(card.id);
                }}
              >
                {cardResolveButton.active ? (
                  <RefreshCw size={10} className="spin" aria-hidden="true" />
                ) : (
                  <GitMerge size={10} aria-hidden="true" />
                )}
                {cardResolveButton.label}
              </button>
            )}
            {card.agentStatus === 'running' && (
              <button
                type="button"
                className="card-stop-btn"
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
