import type { ActiveRunHandle, QueuedAgentRequest } from './types.js';

export const pendingTimers = new Map<string, NodeJS.Timeout>();
export const runningCards = new Set<string>();
export const waitingQueue: QueuedAgentRequest[] = [];
export const activeRuns = new Map<string, ActiveRunHandle>();
export const stoppedCards = new Map<string, string>();

let onCardReadyForReviewHook: ((cardId: string) => void) | null = null;
let onRunSlotReleasedHook: (() => void) | null = null;

export const setOnCardReadyForReview = (
  hook: ((cardId: string) => void) | null,
): void => {
  onCardReadyForReviewHook = hook;
};

export const notifyCardReadyForReview = (cardId: string): void => {
  onCardReadyForReviewHook?.(cardId);
};

export const setOnRunSlotReleased = (hook: (() => void) | null): void => {
  onRunSlotReleasedHook = hook;
};

export const notifyRunSlotReleased = (): void => {
  onRunSlotReleasedHook?.();
};

export const isAgentRunning = (cardId: string): boolean => {
  return runningCards.has(cardId);
};

export const isCardRunning = (cardId: string): boolean => {
  return runningCards.has(cardId);
};

export const isCardQueued = (cardId: string): boolean => {
  return waitingQueue.some((entry) => entry.cardId === cardId);
};

export const waitForActiveRun = (cardId: string): Promise<void> | undefined => {
  return activeRuns.get(cardId)?.done;
};

export const clearPendingTimer = (cardId: string): void => {
  const existing = pendingTimers.get(cardId);
  if (existing) {
    clearTimeout(existing);
    pendingTimers.delete(cardId);
  }
};

export const removeFromWaitingQueue = (cardId: string): boolean => {
  const index = waitingQueue.findIndex((entry) => entry.cardId === cardId);
  if (index !== -1) {
    waitingQueue.splice(index, 1);
    return true;
  }
  return false;
};

export const enqueueWaitingCard = (request: QueuedAgentRequest): void => {
  const existing = waitingQueue.find(
    (entry) => entry.cardId === request.cardId,
  );
  if (existing) {
    if (request.mode !== undefined) {
      existing.mode = request.mode;
    }
    if (request.triggerCommentId !== undefined) {
      existing.triggerCommentId = request.triggerCommentId;
    }
    if (request.heartbeatIntervalMs !== undefined) {
      existing.heartbeatIntervalMs = request.heartbeatIntervalMs;
    }
    return;
  }
  waitingQueue.push({ ...request });
};

export const cancelScheduledCard = (cardId: string): void => {
  clearPendingTimer(cardId);
  removeFromWaitingQueue(cardId);
};

export const detachAllActiveAgents = (): string[] => {
  const detachedCardIds: string[] = [];

  pendingTimers.forEach((timer) => {
    clearTimeout(timer);
  });
  pendingTimers.clear();
  waitingQueue.length = 0;

  activeRuns.forEach((handle, cardId) => {
    handle.detach();
    detachedCardIds.push(cardId);
  });
  activeRuns.clear();
  runningCards.clear();
  stoppedCards.clear();

  return detachedCardIds;
};
