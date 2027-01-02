import { resolveCardRepo } from '../../../shared/repos/repos.js';
import { isTerminalColumn, type RepoConfig } from '../../../shared/types.js';
import { store } from '../../store.js';
import { runAgentForCard } from '../executor/executor.js';
import {
  cancelScheduledCard,
  pendingTimers,
  runningCards,
  waitingQueue,
} from '../state.js';

export function isAutoPickupPaused(): boolean {
  return Boolean(store.getState().config.autoPickupPaused);
}

export function pauseAutoPickup(): string[] {
  const cancelledSet = new Set<string>();

  for (const [cardId, timer] of pendingTimers.entries()) {
    clearTimeout(timer);
    cancelledSet.add(cardId);
  }
  pendingTimers.clear();

  for (const entry of waitingQueue.splice(0)) {
    cancelledSet.add(entry.cardId);
  }

  for (const card of store.getState().cards) {
    if (card.agentStatus === 'queued') {
      cancelledSet.add(card.id);
      store.updateCard(card.id, { agentStatus: 'idle' });
    }
  }

  return Array.from(cancelledSet);
}

export function resumeAutoPickup(): string[] {
  const { config, cards } = store.getState();
  if (config.autoPickupPaused) {
    return [];
  }

  const scheduledCardIds: string[] = [];
  for (const card of cards) {
    if (
      (card.column === 'todo' ||
        card.column === 'request_ai_update' ||
        (card.column === 'plan_review' && !card.plan)) &&
      card.agentStatus === 'idle' &&
      !runningCards.has(card.id)
    ) {
      scheduleCardIfEligible(card.id);
      if (store.getCard(card.id)?.agentStatus === 'queued') {
        scheduledCardIds.push(card.id);
      }
    }
  }

  return scheduledCardIds;
}

export function setAutoPickupPaused(paused: boolean): {
  autoPickupPaused: boolean;
  cancelledCardIds: string[];
  scheduledCardIds: string[];
  config: RepoConfig;
} {
  const prevPaused = isAutoPickupPaused();
  const config = store.updateConfig({ autoPickupPaused: paused });

  if (paused) {
    const cancelledCardIds = pauseAutoPickup();
    return {
      autoPickupPaused: true,
      cancelledCardIds,
      scheduledCardIds: [],
      config,
    };
  }

  const scheduledCardIds = prevPaused ? resumeAutoPickup() : [];
  return {
    autoPickupPaused: false,
    cancelledCardIds: [],
    scheduledCardIds,
    config,
  };
}

export function scheduleCardIfEligible(
  cardId: string,
  options?: { promoteFromTriage?: boolean },
): void {
  const card = store.getCard(cardId);
  if (!card) return;

  cancelScheduledCard(cardId);

  const shouldPromoteFromTriage = Boolean(
    options?.promoteFromTriage && card.column === 'triage',
  );
  const shouldDraftPlanInPlanReview =
    card.column === 'plan_review' && !card.plan;
  const isEligible =
    card.column === 'todo' ||
    card.column === 'request_ai_update' ||
    shouldDraftPlanInPlanReview ||
    shouldPromoteFromTriage;

  if (!isEligible) {
    if (card.agentStatus === 'queued') {
      store.updateCard(cardId, { agentStatus: 'idle' });
    }
    return;
  }

  const { config } = store.getState();
  if (config.autoPickupPaused) {
    if (card.agentStatus === 'queued') {
      store.updateCard(cardId, { agentStatus: 'idle' });
    }
    return;
  }

  const cardRepo = resolveCardRepo(card, config);
  if (!cardRepo.path.trim()) {
    return;
  }

  store.updateCard(cardId, { agentStatus: 'queued' });
  const delayMs = Math.max(1, config.autoPickDelaySec) * 1000;

  const timer = setTimeout(() => {
    pendingTimers.delete(cardId);
    const latest = store.getCard(cardId);
    if (!latest || isTerminalColumn(latest.column)) return;
    if (store.getState().config.autoPickupPaused) {
      if (latest.agentStatus === 'queued') {
        store.updateCard(cardId, { agentStatus: 'idle' });
      }
      return;
    }
    if (latest.column === 'triage') {
      store.updateCard(cardId, { column: 'todo' });
    }
    if (latest.column === 'plan_review') {
      if (latest.plan) {
        if (latest.agentStatus === 'queued') {
          store.updateCard(cardId, { agentStatus: 'idle' });
        }
        return;
      }
      void runAgentForCard(cardId, { mode: 'plan' });
      return;
    }
    void runAgentForCard(cardId);
  }, delayMs);

  pendingTimers.set(cardId, timer);
}
