import type { ActiveRunHandle, QueuedAgentRequest } from './types.js';

export const pendingTimers = new Map<string, NodeJS.Timeout>();
export const runningCards = new Set<string>();
export const waitingQueue: QueuedAgentRequest[] = [];
export const activeRuns = new Map<string, ActiveRunHandle>();
export const stoppedCards = new Map<string, string>();

let onCardReadyForReviewHook: ((cardId: string) => void) | null = null;
let onRunSlotReleasedHook: (() => void) | null = null;

export function setOnCardReadyForReview(
  hook: ((cardId: string) => void) | null,
): void {
  onCardReadyForReviewHook = hook;
}

export function notifyCardReadyForReview(cardId: string): void {
  onCardReadyForReviewHook?.(cardId);
}

export function setOnRunSlotReleased(hook: (() => void) | null): void {
  onRunSlotReleasedHook = hook;
}

export function notifyRunSlotReleased(): void {
  onRunSlotReleasedHook?.();
}

export function isAgentRunning(cardId: string): boolean {
  return runningCards.has(cardId);
}

export function isCardRunning(cardId: string): boolean {
  return runningCards.has(cardId);
}

export function isCardQueued(cardId: string): boolean {
  return waitingQueue.some((entry) => entry.cardId === cardId);
}

export function waitForActiveRun(cardId: string): Promise<void> | undefined {
  return activeRuns.get(cardId)?.done;
}

export function clearPendingTimer(cardId: string): void {
  const existing = pendingTimers.get(cardId);
  if (existing) {
    clearTimeout(existing);
    pendingTimers.delete(cardId);
  }
}

export function removeFromWaitingQueue(cardId: string): boolean {
  const index = waitingQueue.findIndex((entry) => entry.cardId === cardId);
  if (index !== -1) {
    waitingQueue.splice(index, 1);
    return true;
  }
  return false;
}

export function enqueueWaitingCard(request: QueuedAgentRequest): void {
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
}

export function cancelScheduledCard(cardId: string): void {
  clearPendingTimer(cardId);
  removeFromWaitingQueue(cardId);
}

export function detachAllActiveAgents(): string[] {
  const detachedCardIds: string[] = [];

  for (const timer of pendingTimers.values()) {
    clearTimeout(timer);
  }
  pendingTimers.clear();
  waitingQueue.length = 0;

  for (const [cardId, handle] of activeRuns.entries()) {
    handle.detach();
    detachedCardIds.push(cardId);
  }
  activeRuns.clear();
  runningCards.clear();
  stoppedCards.clear();

  return detachedCardIds;
}
