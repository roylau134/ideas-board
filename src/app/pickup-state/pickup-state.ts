import type { Card } from '../../shared/types.js';

export interface PickupCardCounts {
  todoIdleCount: number;
  updateIdleCount: number;
  totalWaitingCount: number;
  queuedCount: number;
  runningCount: number;
}

export interface PickupDisplayInput {
  autoPickupPaused: boolean;
  cards: Pick<Card, 'column' | 'agentStatus'>[];
}

export interface PickupDisplayState {
  paused: boolean;
  counts: PickupCardCounts;
  headerButtonLabel: string;
  headerButtonTitle: string;
  todoColumnLabel: string;
  todoColumnTitle: string;
  bannerText: string | null;
}

export const countPickupCards = (
  cards: Pick<Card, 'column' | 'agentStatus'>[],
): PickupCardCounts => {
  let todoIdleCount = 0;
  let updateIdleCount = 0;
  let queuedCount = 0;
  let runningCount = 0;

  cards.forEach((card) => {
    if (card.agentStatus === 'running') {
      runningCount += 1;
    } else if (card.agentStatus === 'queued') {
      queuedCount += 1;
    } else if (card.agentStatus === 'idle') {
      if (card.column === 'todo') {
        todoIdleCount += 1;
      } else if (card.column === 'request_ai_update') {
        updateIdleCount += 1;
      }
    }
  });

  return {
    todoIdleCount,
    updateIdleCount,
    totalWaitingCount: todoIdleCount + updateIdleCount,
    queuedCount,
    runningCount,
  };
};

export const computePickupDisplayState = (
  input: PickupDisplayInput,
): PickupDisplayState => {
  const paused = Boolean(input.autoPickupPaused);
  const counts = countPickupCards(input.cards);

  if (!paused) {
    return {
      paused: false,
      counts,
      headerButtonLabel: 'Stop Pickup',
      headerButtonTitle:
        'Stop the LLM from automatically picking up cards from TODO (already-running agents will continue)',
      todoColumnLabel: 'Pause',
      todoColumnTitle: 'Pause automatic LLM pickup from TODO',
      bannerText: null,
    };
  }

  const waitingDetail =
    counts.totalWaitingCount > 0
      ? `${counts.totalWaitingCount} card${counts.totalWaitingCount === 1 ? '' : 's'} waiting in queue`
      : 'no cards waiting yet';

  const runningDetail =
    counts.runningCount > 0
      ? `${counts.runningCount} running agent${counts.runningCount === 1 ? '' : 's'} will finish normally`
      : 'manual Run Agent Now and Resolve Conflict still work';

  return {
    paused: true,
    counts,
    headerButtonLabel: 'Resume Pickup',
    headerButtonTitle:
      counts.totalWaitingCount > 0
        ? `Resume automatic LLM pickup (${counts.totalWaitingCount} waiting card${counts.totalWaitingCount === 1 ? '' : 's'})`
        : 'Resume automatic LLM pickup for TODO cards',
    todoColumnLabel: 'Paused · Resume',
    todoColumnTitle:
      'LLM auto-pickup is paused — click to resume picking up TODO cards',
    bannerText: `Cards in TODO won't be picked up automatically (${waitingDetail}; ${runningDetail}).`,
  };
};
