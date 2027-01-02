import { isTerminalColumn } from '../../../shared/types.js';
import { store as defaultStore } from '../../store.js';
import type { SyncResult } from '../types.js';

export type ConflictGuardOutcome =
  'checked_clean' | 'triggered_resolve' | 'retry_limit_reached' | 'skipped';

export interface PrConflictGuardOptions {
  runSync: (cardId: string) => Promise<SyncResult>;
  triggerResolveConflict: (cardId: string) => Promise<unknown> | unknown;
  store?: typeof defaultStore;
  maxAutoRetries?: number;
}

export interface PrConflictGuard {
  handleCardReadyForReview: (cardId: string) => Promise<ConflictGuardOutcome>;
  resetRetries: (cardId: string) => void;
}

export const createPrConflictGuard = (
  options: PrConflictGuardOptions,
): PrConflictGuard => {
  const targetStore = options.store ?? defaultStore;
  const maxAutoRetries = Math.max(0, options.maxAutoRetries ?? 1);
  const retryCounts = new Map<string, number>();

  return {
    resetRetries(cardId: string): void {
      retryCounts.delete(cardId);
    },

    async handleCardReadyForReview(
      cardId: string,
    ): Promise<ConflictGuardOutcome> {
      const initial = targetStore.getCard(cardId);
      if (
        !initial ||
        isTerminalColumn(initial.column) ||
        initial.column !== 'pr_review'
      ) {
        return 'skipped';
      }

      try {
        await options.runSync(cardId);
      } catch {
        return 'skipped';
      }

      const updated = targetStore.getCard(cardId);
      if (
        !updated ||
        isTerminalColumn(updated.column) ||
        updated.column !== 'pr_review'
      ) {
        retryCounts.delete(cardId);
        return 'skipped';
      }

      if (
        updated.agentStatus === 'running' ||
        updated.agentStatus === 'queued'
      ) {
        return 'skipped';
      }

      const prStatus = updated.prStatus;
      const isOpen = prStatus?.state === 'open' || prStatus?.state === 'draft';
      const isConflicting = isOpen && prStatus?.mergeable === 'conflicting';

      if (!isConflicting) {
        if (prStatus?.mergeable === 'mergeable') {
          retryCounts.delete(cardId);
        }
        return 'checked_clean';
      }

      const prLabel = prStatus?.number ? `PR #${prStatus.number}` : 'PR';
      const prSuffix = updated.prUrl ? ` (${updated.prUrl})` : '';
      const usedRetries = retryCounts.get(cardId) ?? 0;

      if (usedRetries >= maxAutoRetries) {
        targetStore.addComment(
          cardId,
          'system',
          `⚠️ ${prLabel}${prSuffix} still has merge conflicts after automatic conflict resolution. Please review or click **Resolve Conflict** to retry.`,
        );
        return 'retry_limit_reached';
      }

      retryCounts.set(cardId, usedRetries + 1);
      targetStore.addComment(
        cardId,
        'system',
        `⚠️ Merge conflicts detected on ${prLabel}${prSuffix}. Automatically pinging the agent to resolve conflicts...`,
      );
      await options.triggerResolveConflict(cardId);
      return 'triggered_resolve';
    },
  };
};
