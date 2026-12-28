import type { ActiveRunHandle } from './types.js';

export const pendingTimers = new Map<string, NodeJS.Timeout>();
export const runningCards = new Set<string>();
export const activeRuns = new Map<string, ActiveRunHandle>();
export const stoppedCards = new Map<string, string>();

let onCardReadyForReviewHook: ((cardId: string) => void) | null = null;

export function setOnCardReadyForReview(hook: ((cardId: string) => void) | null): void {
  onCardReadyForReviewHook = hook;
}

export function notifyCardReadyForReview(cardId: string): void {
  onCardReadyForReviewHook?.(cardId);
}

export function isAgentRunning(cardId: string): boolean {
  return runningCards.has(cardId);
}

export function isCardRunning(cardId: string): boolean {
  return runningCards.has(cardId);
}

export function waitForActiveRun(cardId: string): Promise<void> | undefined {
  return activeRuns.get(cardId)?.done;
}

export function cancelScheduledCard(cardId: string): void {
  const existing = pendingTimers.get(cardId);
  if (existing) {
    clearTimeout(existing);
    pendingTimers.delete(cardId);
  }
}

export function detachAllActiveAgents(): string[] {
  const detachedCardIds: string[] = [];

  for (const timer of pendingTimers.values()) {
    clearTimeout(timer);
  }
  pendingTimers.clear();

  for (const [cardId, handle] of activeRuns.entries()) {
    handle.detach();
    detachedCardIds.push(cardId);
  }
  activeRuns.clear();
  runningCards.clear();
  stoppedCards.clear();

  return detachedCardIds;
}
