import { Badge, Box, Text } from 'braid-design-system';
import { Ban, FileText, Pause, Play, RefreshCw } from 'lucide-react';

import { resolveRepoColorMap } from '../../../shared/repo-color/repo-color';
import { resolveCardRepo } from '../../../shared/repos/repos';
import type { ColumnId } from '../../../shared/types';
import { useBoard } from '../../context/BoardContext/BoardContext';
import { useCardDrag } from '../../context/CardDragContext/CardDragContext';
import { computePlanReviewDisplayState } from '../../plan-review-state/plan-review-state';
import { isCardMissingPrLink } from '../../pr-status/pr-status';
import { cx } from '../../styles/cx';
import { BoardCard } from '../BoardCard/BoardCard';

import * as baseStyles from '../../styles/base.css';
import * as boardStyles from './BoardColumn.css';

interface BoardColumnProps {
  column: { id: ColumnId; title: string; description: string };
}

export function BoardColumn({ column }: BoardColumnProps) {
  const {
    state,
    repos,
    visibleCards,
    runningCount,
    maxConcurrentCards,
    pickupDisplay,
    togglingPickup,
    toggleAutoPickup,
    togglingPlanApproval,
    togglePlanApproval,
    syncing,
    syncStatus,
    syncNow,
  } = useBoard();
  const { dropCardOnColumn } = useCardDrag();

  const cards = visibleCards.filter((c) => c.column === column.id);
  const showRepoBadge = repos.length > 1;
  const repoColorMap = showRepoBadge ? resolveRepoColorMap(repos) : null;
  const requirePlanApproval = Boolean(state.config.requirePlanApproval);
  const untrackedCount =
    column.id === 'pr_review'
      ? cards.filter((c) => isCardMissingPrLink(c)).length
      : 0;
  const isTodoPaused = column.id === 'todo' && pickupDisplay.paused;
  const isCancelledCol = column.id === 'cancelled';
  const isPlanReviewCol = column.id === 'plan_review';
  const planReviewDisplay = isPlanReviewCol
    ? computePlanReviewDisplayState(requirePlanApproval)
    : null;
  const isSyncBusy = syncing || Boolean(syncStatus?.inFlight);

  return (
    <Box
      component="section"
      background="neutralLight"
      borderRadius="large"
      className={[
        boardStyles.column,
        isTodoPaused && boardStyles.columnPickupPaused,
        isCancelledCol && boardStyles.columnCancelled,
      ]}
      data-testid="column"
      data-column={column.id}
      data-cancelled={isCancelledCol ? 'true' : undefined}
      onDragOver={(e) => e.preventDefault()}
      onDrop={() => dropCardOnColumn(column.id)}
    >
      <Box
        className={boardStyles.columnHeader}
        data-testid="column-header"
        title={column.description}
      >
        <Box
          component="span"
          className={boardStyles.columnTitle}
          data-testid="column-title"
        >
          {isCancelledCol && (
            <Ban
              size={13}
              className={boardStyles.columnTitleIcon}
              aria-hidden="true"
            />
          )}
          <Text
            size="small"
            weight="strong"
            tone={isCancelledCol ? 'secondary' : 'neutral'}
          >
            {column.title}
          </Text>
        </Box>
        <Box
          component="span"
          className={boardStyles.columnHeaderMeta}
          data-testid="column-header-meta"
        >
          {column.id === 'todo' && (
            <Box
              component="button"
              type="button"
              className={cx(
                boardStyles.columnPickupBtn,
                pickupDisplay.paused && boardStyles.columnPickupBtnPaused,
              )}
              data-testid="column-pickup-btn"
              onClick={() => void toggleAutoPickup(!pickupDisplay.paused)}
              disabled={togglingPickup}
              title={pickupDisplay.todoColumnTitle}
              aria-pressed={pickupDisplay.paused}
            >
              {pickupDisplay.paused ? <Play size={10} /> : <Pause size={10} />}
              {pickupDisplay.todoColumnLabel}
            </Box>
          )}
          {planReviewDisplay && (
            <Box
              component="button"
              type="button"
              className={cx(
                boardStyles.columnPlanBtn,
                planReviewDisplay.enabled && boardStyles.columnPlanBtnActive,
              )}
              data-testid="column-plan-btn"
              onClick={() =>
                void togglePlanApproval(!planReviewDisplay.enabled)
              }
              disabled={togglingPlanApproval}
              title={planReviewDisplay.headerButtonTitle}
              aria-pressed={planReviewDisplay.enabled}
            >
              <FileText size={10} />
              {planReviewDisplay.headerButtonLabel}
            </Box>
          )}
          {column.id === 'pr_review' && cards.length > 0 && (
            <Box
              component="button"
              type="button"
              className={boardStyles.columnSyncBtn}
              data-testid="column-sync-btn"
              onClick={() => void syncNow()}
              disabled={isSyncBusy}
              title="Check PR status and auto-move merged/closed cards"
            >
              <RefreshCw
                size={11}
                className={isSyncBusy ? baseStyles.spin : undefined}
              />
              Sync
            </Box>
          )}
          {untrackedCount > 0 && (
            <Badge
              tone="caution"
              title={`${untrackedCount} card${untrackedCount === 1 ? '' : 's'} missing a GitHub PR URL — link a PR so auto-refresh can move merged cards to Done`}
            >
              {untrackedCount} no PR
            </Badge>
          )}
          <Box
            component="span"
            className={boardStyles.columnCount}
            data-testid="column-count"
            title={
              column.id === 'in_progress'
                ? `Running agents: ${runningCount} / ${maxConcurrentCards} max`
                : undefined
            }
          >
            <Text size="xsmall" tone="secondary">
              {column.id === 'in_progress'
                ? `${runningCount}/${maxConcurrentCards} max`
                : cards.length}
            </Text>
          </Box>
        </Box>
      </Box>
      <Box className={boardStyles.columnBody}>
        {planReviewDisplay && cards.length === 0 && (
          <Box
            className={boardStyles.columnEmptyHint}
            data-testid="column-empty-hint"
          >
            <Text size="xsmall" tone="secondary">
              {planReviewDisplay.emptyHint}
            </Text>
          </Box>
        )}
        {cards.map((card) => {
          const cardRepo = showRepoBadge
            ? resolveCardRepo(card, state.config)
            : null;
          return (
            <BoardCard
              key={card.id}
              card={card}
              repoName={cardRepo?.name}
              repoColor={cardRepo ? repoColorMap?.get(cardRepo.id) : undefined}
            />
          );
        })}
      </Box>
    </Box>
  );
}
