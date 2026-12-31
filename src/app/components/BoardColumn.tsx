import { Badge, Box, Text } from 'braid-design-system';
import { Ban, Pause, Play, RefreshCw } from 'lucide-react';
import type { Card, ColumnId, SyncStatus } from '../../shared/types';
import type { PickupDisplayState } from '../pickup-state';
import { isCardMissingPrLink } from '../pr-status';
import { BoardCard } from './BoardCard';

interface BoardColumnProps {
  column: { id: ColumnId; title: string; description: string };
  cards: Card[];
  runningCount: number;
  maxConcurrentCards: number;
  nowMs: number;
  pickupDisplay: PickupDisplayState;
  togglingPickup: boolean;
  onTogglePickup: (nextPaused: boolean) => void;
  syncing: boolean;
  syncStatus: SyncStatus | null;
  onSyncNow: () => void;
  resolvingCardIds: Record<string, boolean>;
  onDragStartCard: (cardId: string) => void;
  onDropCard: (columnId: ColumnId) => void;
  onSelectCard: (cardId: string) => void;
  onResolveConflictCard: (cardId: string) => void;
  onStopAgentCard: (cardId: string) => void;
}

export function BoardColumn({
  column,
  cards,
  runningCount,
  maxConcurrentCards,
  nowMs,
  pickupDisplay,
  togglingPickup,
  onTogglePickup,
  syncing,
  syncStatus,
  onSyncNow,
  resolvingCardIds,
  onDragStartCard,
  onDropCard,
  onSelectCard,
  onResolveConflictCard,
  onStopAgentCard,
}: BoardColumnProps) {
  const untrackedCount =
    column.id === 'pr_review' ? cards.filter((c) => isCardMissingPrLink(c)).length : 0;
  const isTodoPaused = column.id === 'todo' && pickupDisplay.paused;
  const isCancelledCol = column.id === 'cancelled';
  const isSyncBusy = syncing || Boolean(syncStatus?.inFlight);

  return (
    <Box
      component="section"
      background="neutralLight"
      borderRadius="large"
      className={`column ${isTodoPaused ? 'column-pickup-paused' : ''} ${isCancelledCol ? 'column-cancelled' : ''}`}
      onDragOver={(e) => e.preventDefault()}
      onDrop={() => onDropCard(column.id)}
    >
      <div className="column-header" title={column.description}>
        <span className="column-title">
          {isCancelledCol && <Ban size={13} className="column-title-icon" aria-hidden="true" />}
          <Text size="small" weight="strong" tone={isCancelledCol ? 'secondary' : 'neutral'}>
            {column.title}
          </Text>
        </span>
        <span className="column-header-meta">
          {column.id === 'todo' && (
            <button
              type="button"
              className={`column-pickup-btn ${pickupDisplay.paused ? 'paused' : ''}`}
              onClick={() => onTogglePickup(!pickupDisplay.paused)}
              disabled={togglingPickup}
              title={pickupDisplay.todoColumnTitle}
              aria-pressed={pickupDisplay.paused}
            >
              {pickupDisplay.paused ? <Play size={10} /> : <Pause size={10} />}
              {pickupDisplay.todoColumnLabel}
            </button>
          )}
          {column.id === 'pr_review' && cards.length > 0 && (
            <button
              type="button"
              className="column-sync-btn"
              onClick={onSyncNow}
              disabled={isSyncBusy}
              title="Check PR status and auto-move merged/closed cards"
            >
              <RefreshCw size={11} className={isSyncBusy ? 'spin' : ''} />
              Sync
            </button>
          )}
          {untrackedCount > 0 && (
            <Badge
              tone="caution"
              title={`${untrackedCount} card${untrackedCount === 1 ? '' : 's'} missing a GitHub PR URL — link a PR so auto-refresh can move merged cards to Done`}
            >
              {untrackedCount} no PR
            </Badge>
          )}
          <span
            className="column-count"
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
          </span>
        </span>
      </div>
      <div className="column-body">
        {cards.map((card) => (
          <BoardCard
            key={card.id}
            card={card}
            nowMs={nowMs}
            resolvingFromCard={Boolean(resolvingCardIds[card.id])}
            onDragStart={() => onDragStartCard(card.id)}
            onSelect={() => onSelectCard(card.id)}
            onResolveConflict={() => onResolveConflictCard(card.id)}
            onStopAgent={() => onStopAgentCard(card.id)}
          />
        ))}
      </div>
    </Box>
  );
}
