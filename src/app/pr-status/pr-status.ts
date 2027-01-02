import {
  isTerminalColumn,
  type Card,
  type CardPrStatus,
  type SyncError,
  type SyncStatus,
} from '../../shared/types.js';

export type PrStatusBadgeTone =
  'merged' | 'closed' | 'conflict' | 'approved' | 'changes' | 'draft' | 'open';

export interface PrStatusBadge {
  tone: PrStatusBadgeTone;
  label: string;
  title: string;
}

export interface CardSyncResultSummary {
  mergedCardIds?: string[];
  closedCardIds?: string[];
  updatedPrUrlCardIds?: string[];
  statusUpdatedCardIds?: string[];
  errors?: SyncError[];
}

export interface CardSyncFeedback {
  tone: 'success' | 'info' | 'warning' | 'error';
  message: string;
}

const GITHUB_PR_NUMBER_RE =
  /https?:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/pull\/(\d+)/i;

export const extractPrNumber = (prUrl?: string): number | null => {
  if (!prUrl) return null;
  const match = prUrl.match(GITHUB_PR_NUMBER_RE);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isInteger(num) && num > 0 ? num : null;
};

export const isCardMissingPrLink = (
  card: Pick<Card, 'column' | 'prUrl'>,
): boolean => {
  return card.column === 'pr_review' && extractPrNumber(card.prUrl) === null;
};

export const isPrConflicting = (prStatus?: CardPrStatus): boolean => {
  if (!prStatus) return false;
  if (prStatus.state === 'merged' || prStatus.state === 'closed') return false;
  return prStatus.mergeable === 'conflicting';
};

export const hasPrConflict = (
  card: Pick<Card, 'column' | 'prStatus'>,
): boolean => {
  return !isTerminalColumn(card.column) && isPrConflicting(card.prStatus);
};

export const getPrStatusBadge = (
  prStatus?: CardPrStatus,
): PrStatusBadge | null => {
  if (!prStatus) return null;
  const checkedSuffix = prStatus.checkedAt
    ? ` (checked ${new Date(prStatus.checkedAt).toLocaleTimeString()})`
    : '';

  if (prStatus.state === 'merged') {
    return {
      tone: 'merged',
      label: 'Merged',
      title: `PR #${prStatus.number} is merged${checkedSuffix}`,
    };
  }
  if (prStatus.state === 'closed') {
    return {
      tone: 'closed',
      label: 'Closed',
      title: `PR #${prStatus.number} was closed without merging${checkedSuffix}`,
    };
  }
  if (prStatus.mergeable === 'conflicting') {
    return {
      tone: 'conflict',
      label: 'Conflicts',
      title: `PR #${prStatus.number} has merge conflicts${checkedSuffix}`,
    };
  }
  if (prStatus.reviewDecision === 'changes_requested') {
    return {
      tone: 'changes',
      label: 'Changes Req',
      title: `PR #${prStatus.number} has changes requested${checkedSuffix}`,
    };
  }
  if (prStatus.reviewDecision === 'approved') {
    return {
      tone: 'approved',
      label: 'Approved',
      title: `PR #${prStatus.number} is approved and ready to merge${checkedSuffix}`,
    };
  }
  if (prStatus.state === 'draft') {
    return {
      tone: 'draft',
      label: 'Draft',
      title: `PR #${prStatus.number} is a draft PR${checkedSuffix}`,
    };
  }
  return {
    tone: 'open',
    label: 'Open',
    title: `PR #${prStatus.number} is open${checkedSuffix}`,
  };
};

export const formatSyncNotice = (
  syncStatus: SyncStatus | null | undefined,
): string | null => {
  if (!syncStatus) return null;
  const mergedCount = syncStatus.lastMergedCount ?? 0;
  const closedCount = syncStatus.lastClosedCount ?? 0;
  if (mergedCount === 0 && closedCount === 0) return null;

  const parts: string[] = [];
  if (mergedCount > 0) {
    parts.push(
      `moved ${mergedCount} merged PR${mergedCount === 1 ? '' : 's'} to Done`,
    );
  }
  if (closedCount > 0) {
    parts.push(
      `moved ${closedCount} closed PR${closedCount === 1 ? '' : 's'} to Triage`,
    );
  }
  return `Auto-synced: ${parts.join(' and ')}.`;
};

export const formatCardSyncFeedback = (
  card: Pick<Card, 'id' | 'prUrl' | 'prStatus'>,
  result: CardSyncResultSummary,
): CardSyncFeedback => {
  if (result.mergedCardIds?.includes(card.id)) {
    const prNum = card.prStatus?.number ?? extractPrNumber(card.prUrl);
    return {
      tone: 'success',
      message: prNum
        ? `PR #${prNum} is merged — auto-moved to Done.`
        : 'PR is merged — auto-moved to Done.',
    };
  }

  if (result.closedCardIds?.includes(card.id)) {
    const prNum = card.prStatus?.number ?? extractPrNumber(card.prUrl);
    return {
      tone: 'warning',
      message: prNum
        ? `PR #${prNum} was closed without merging — auto-moved to Triage.`
        : 'PR was closed without merging — auto-moved to Triage.',
    };
  }

  if (result.errors && result.errors.length > 0) {
    return {
      tone: 'error',
      message: result.errors.map((e) => `${e.repo}: ${e.message}`).join('; '),
    };
  }

  const badge = getPrStatusBadge(card.prStatus);
  if (badge && card.prStatus) {
    return {
      tone:
        badge.tone === 'conflict' || badge.tone === 'changes'
          ? 'warning'
          : 'info',
      message: `PR #${card.prStatus.number} status: ${badge.label}.`,
    };
  }

  if (!extractPrNumber(card.prUrl)) {
    return {
      tone: 'warning',
      message:
        'No GitHub PR linked yet — attach a PR URL to enable status checks and auto-move.',
    };
  }

  return {
    tone: 'info',
    message: 'PR status checked — no status change detected.',
  };
};
