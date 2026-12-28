import { isTerminalColumn, type Card, type CardPrStatus, type SyncError, type SyncStatus } from '../shared/types.js';

export type RefreshPhase = 'syncing' | 'active' | 'paused' | 'error' | 'offline';

export type PrStatusBadgeTone =
  | 'merged'
  | 'closed'
  | 'conflict'
  | 'approved'
  | 'changes'
  | 'draft'
  | 'open';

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

export interface RefreshDisplayInput {
  connected: boolean;
  autoRefreshEnabled: boolean;
  isRefreshing: boolean;
  lastUpdatedAt: Date | null;
  nextRefreshAt: number | null;
  nowMs: number;
  intervalMs: number;
  syncStatus: SyncStatus | null;
  lastFetchError: string | null;
  locale?: string;
}

export interface RefreshDisplayState {
  phase: RefreshPhase;
  label: string;
  detail: string;
  countdownSec: number | null;
  progressPct: number;
  tooltip: string;
  errorSummary: string | null;
}

const GITHUB_PR_NUMBER_RE = /https?:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/pull\/(\d+)/i;

export function extractPrNumber(prUrl?: string): number | null {
  if (!prUrl) return null;
  const match = prUrl.match(GITHUB_PR_NUMBER_RE);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isInteger(num) && num > 0 ? num : null;
}

export function isCardMissingPrLink(card: Pick<Card, 'column' | 'prUrl'>): boolean {
  return card.column === 'pr_review' && extractPrNumber(card.prUrl) === null;
}

export function isPrConflicting(prStatus?: CardPrStatus): boolean {
  if (!prStatus) return false;
  if (prStatus.state === 'merged' || prStatus.state === 'closed') return false;
  return prStatus.mergeable === 'conflicting';
}

export function hasPrConflict(card: Pick<Card, 'column' | 'prStatus'>): boolean {
  return !isTerminalColumn(card.column) && isPrConflicting(card.prStatus);
}

export function getPrStatusBadge(prStatus?: CardPrStatus): PrStatusBadge | null {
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
}

export function formatSyncNotice(syncStatus: SyncStatus | null | undefined): string | null {
  if (!syncStatus) return null;
  const mergedCount = syncStatus.lastMergedCount ?? 0;
  const closedCount = syncStatus.lastClosedCount ?? 0;
  if (mergedCount === 0 && closedCount === 0) return null;

  const parts: string[] = [];
  if (mergedCount > 0) {
    parts.push(`moved ${mergedCount} merged PR${mergedCount === 1 ? '' : 's'} to Done`);
  }
  if (closedCount > 0) {
    parts.push(`moved ${closedCount} closed PR${closedCount === 1 ? '' : 's'} to Triage`);
  }
  return `Auto-synced: ${parts.join(' and ')}.`;
}

export function formatCardSyncFeedback(
  card: Pick<Card, 'id' | 'prUrl' | 'prStatus'>,
  result: CardSyncResultSummary,
): CardSyncFeedback {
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
      tone: badge.tone === 'conflict' || badge.tone === 'changes' ? 'warning' : 'info',
      message: `PR #${card.prStatus.number} status: ${badge.label}.`,
    };
  }

  if (!extractPrNumber(card.prUrl)) {
    return {
      tone: 'warning',
      message: 'No GitHub PR linked yet — attach a PR URL to enable status checks and auto-move.',
    };
  }

  return {
    tone: 'info',
    message: 'PR status checked — no status change detected.',
  };
}

function formatClock(dateOrIso: Date | string | null, locale?: string): string | null {
  if (!dateOrIso) return null;
  const d = typeof dateOrIso === 'string' ? new Date(dateOrIso) : dateOrIso;
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleTimeString(locale);
}

function computeCountdown(
  autoRefreshEnabled: boolean,
  nextRefreshAt: number | null,
  nowMs: number,
  intervalMs: number,
): { countdownSec: number | null; progressPct: number } {
  if (!autoRefreshEnabled || nextRefreshAt === null || intervalMs <= 0) {
    return { countdownSec: null, progressPct: 0 };
  }
  const remainingMs = Math.max(0, Math.min(intervalMs, nextRefreshAt - nowMs));
  const countdownSec = Math.max(1, Math.ceil(remainingMs / 1000));
  const elapsedPct = ((intervalMs - remainingMs) / intervalMs) * 100;
  return {
    countdownSec,
    progressPct: Math.max(0, Math.min(100, Math.round(elapsedPct))),
  };
}

function buildTooltip(input: RefreshDisplayInput, errorSummary: string | null): string {
  const { autoRefreshEnabled, intervalMs, syncStatus, lastUpdatedAt, lastFetchError, locale } = input;
  const lines: string[] = [];
  const intervalSec = Math.max(1, Math.round(intervalMs / 1000));

  lines.push(
    autoRefreshEnabled
      ? `Board auto-refresh: Active (every ${intervalSec}s)`
      : 'Board auto-refresh: Paused (click to resume)',
  );

  const updatedText = formatClock(lastUpdatedAt, locale);
  if (updatedText) {
    lines.push(`Last board update: ${updatedText}`);
  }

  if (syncStatus) {
    const syncStateText = syncStatus.inFlight
      ? 'Running now'
      : !syncStatus.enabled
        ? 'Disabled on server'
        : syncStatus.status === 'error'
          ? 'Error'
          : syncStatus.status === 'ok'
            ? 'Healthy'
            : 'Waiting for first check';
    lines.push(`PR merge auto-sync: ${syncStateText}`);

    const lastSyncText = formatClock(syncStatus.lastCompletedAt, locale);
    if (lastSyncText) {
      lines.push(`Last PR sync: ${lastSyncText}`);
    }

    lines.push(
      `Tracked PR cards: ${syncStatus.trackedPrCards} (${syncStatus.checkedRepos} repo${syncStatus.checkedRepos === 1 ? '' : 's'})`,
    );

    if (syncStatus.untrackedPrReviewCards > 0) {
      lines.push(
        `PR Review cards missing PR link: ${syncStatus.untrackedPrReviewCards} (cannot auto-move to Done without a PR URL)`,
      );
    }

    if (syncStatus.lastMergedCount > 0) {
      lines.push(`Last sync moved ${syncStatus.lastMergedCount} merged PR(s) to Done`);
    }

    if ((syncStatus.lastClosedCount ?? 0) > 0) {
      lines.push(`Last sync moved ${syncStatus.lastClosedCount} closed PR(s) to Triage`);
    }
  }

  if (errorSummary) {
    lines.push(`Error: ${errorSummary}`);
  } else if (lastFetchError) {
    lines.push(`Fetch error: ${lastFetchError}`);
  }

  return lines.join('\n');
}

export function computeRefreshDisplayState(input: RefreshDisplayInput): RefreshDisplayState {
  const {
    connected,
    autoRefreshEnabled,
    isRefreshing,
    lastUpdatedAt,
    nextRefreshAt,
    nowMs,
    intervalMs,
    syncStatus,
    lastFetchError,
    locale,
  } = input;

  const intervalSec = Math.max(1, Math.round(intervalMs / 1000));
  const updatedClock = formatClock(lastUpdatedAt, locale);
  const syncClock = formatClock(syncStatus?.lastCompletedAt ?? null, locale);

  const errorSummary =
    syncStatus && syncStatus.errors.length > 0
      ? syncStatus.errors.map((e) => `${e.repo}: ${e.message}`).join('; ')
      : null;

  const { countdownSec, progressPct } = computeCountdown(
    autoRefreshEnabled,
    nextRefreshAt,
    nowMs,
    intervalMs,
  );

  const tooltip = buildTooltip(input, errorSummary);

  if (syncStatus?.inFlight || isRefreshing) {
    return {
      phase: 'syncing',
      label: syncStatus?.inFlight ? 'Syncing PRs...' : 'Refreshing...',
      detail: updatedClock ? `Last ${updatedClock}` : 'Checking board',
      countdownSec: null,
      progressPct: 100,
      tooltip,
      errorSummary,
    };
  }

  if (!connected && lastFetchError) {
    return {
      phase: 'offline',
      label: 'Refresh Offline',
      detail: countdownSec ? `Retry in ${countdownSec}s` : 'Disconnected',
      countdownSec,
      progressPct,
      tooltip,
      errorSummary: lastFetchError,
    };
  }

  if (!autoRefreshEnabled) {
    return {
      phase: 'paused',
      label: 'Auto Paused',
      detail: updatedClock ? `Updated ${updatedClock}` : 'Click to resume',
      countdownSec: null,
      progressPct: 0,
      tooltip,
      errorSummary,
    };
  }

  if (syncStatus?.status === 'error' && errorSummary) {
    return {
      phase: 'error',
      label: 'PR Sync Error',
      detail: countdownSec ? `Retry in ${countdownSec}s` : syncClock ?? 'Check gh CLI',
      countdownSec,
      progressPct,
      tooltip,
      errorSummary,
    };
  }

  const label =
    syncStatus && !syncStatus.enabled ? `Auto ${intervalSec}s · PR Sync Off` : `Auto ${intervalSec}s`;

  const detailParts: string[] = [];
  if (countdownSec !== null) {
    detailParts.push(`next ${countdownSec}s`);
  }
  const clock = syncClock ?? updatedClock;
  if (clock) {
    detailParts.push(clock);
  }

  return {
    phase: 'active',
    label,
    detail: detailParts.join(' · ') || 'Active',
    countdownSec,
    progressPct,
    tooltip,
    errorSummary: null,
  };
}
