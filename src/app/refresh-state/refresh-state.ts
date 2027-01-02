import type { SyncStatus } from '../../shared/types.js';

export {
  extractPrNumber,
  formatCardSyncFeedback,
  formatSyncNotice,
  getPrStatusBadge,
  hasPrConflict,
  isCardMissingPrLink,
  isPrConflicting,
  type CardSyncFeedback,
  type CardSyncResultSummary,
  type PrStatusBadge,
  type PrStatusBadgeTone,
} from '../pr-status/pr-status.js';

export type RefreshPhase =
  'syncing' | 'active' | 'paused' | 'error' | 'offline';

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
  actionLabel: string;
  countdownSec: number | null;
  progressPct: number;
  tooltip: string;
  errorSummary: string | null;
}

const formatClock = (
  dateOrIso: Date | string | null,
  locale?: string,
): string | null => {
  if (!dateOrIso) return null;
  const d = typeof dateOrIso === 'string' ? new Date(dateOrIso) : dateOrIso;
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleTimeString(locale);
};

const computeCountdown = (
  autoRefreshEnabled: boolean,
  nextRefreshAt: number | null,
  nowMs: number,
  intervalMs: number,
): { countdownSec: number | null; progressPct: number } => {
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
};

const buildTooltip = (
  input: RefreshDisplayInput,
  errorSummary: string | null,
  isSyncing: boolean,
): string => {
  const {
    autoRefreshEnabled,
    intervalMs,
    syncStatus,
    lastUpdatedAt,
    lastFetchError,
    locale,
  } = input;
  const lines: string[] = [];
  const intervalSec = Math.max(1, Math.round(intervalMs / 1000));

  lines.push(
    isSyncing
      ? 'Refreshing board & syncing merged PRs...'
      : 'Click to refresh board & sync merged PRs now',
  );

  lines.push(
    autoRefreshEnabled
      ? `Board auto-refresh: Active (every ${intervalSec}s)`
      : 'Board auto-refresh: Paused (click play to resume)',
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
      lines.push(
        `Last sync moved ${syncStatus.lastMergedCount} merged PR(s) to Done`,
      );
    }

    if ((syncStatus.lastClosedCount ?? 0) > 0) {
      lines.push(
        `Last sync moved ${syncStatus.lastClosedCount} closed PR(s) to Triage`,
      );
    }
  }

  if (errorSummary) {
    lines.push(`Error: ${errorSummary}`);
  } else if (lastFetchError) {
    lines.push(`Fetch error: ${lastFetchError}`);
  }

  return lines.join('\n');
};

export const computeRefreshDisplayState = (
  input: RefreshDisplayInput,
): RefreshDisplayState => {
  const {
    connected,
    autoRefreshEnabled,
    isRefreshing,
    nextRefreshAt,
    nowMs,
    intervalMs,
    syncStatus,
    lastFetchError,
  } = input;

  const intervalSec = Math.max(1, Math.round(intervalMs / 1000));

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

  const isSyncing = Boolean(syncStatus?.inFlight || isRefreshing);
  const tooltip = buildTooltip(input, errorSummary, isSyncing);

  if (isSyncing) {
    return {
      phase: 'syncing',
      label: syncStatus?.inFlight ? 'Syncing...' : 'Refreshing...',
      detail: '',
      actionLabel: 'Refreshing board and syncing merged PRs',
      countdownSec: null,
      progressPct: 100,
      tooltip,
      errorSummary,
    };
  }

  if (!connected && lastFetchError) {
    return {
      phase: 'offline',
      label: 'Offline',
      detail: countdownSec !== null ? `${countdownSec}s` : '',
      actionLabel: 'Board offline — click to retry refresh',
      countdownSec,
      progressPct,
      tooltip,
      errorSummary: lastFetchError,
    };
  }

  if (!autoRefreshEnabled) {
    return {
      phase: 'paused',
      label: 'Paused',
      detail: '',
      actionLabel: 'Auto-refresh paused — click to refresh now',
      countdownSec: null,
      progressPct: 0,
      tooltip,
      errorSummary,
    };
  }

  if (syncStatus?.status === 'error' && errorSummary) {
    return {
      phase: 'error',
      label: 'Sync err',
      detail: countdownSec !== null ? `${countdownSec}s` : '',
      actionLabel: 'PR sync error — click to retry sync',
      countdownSec,
      progressPct,
      tooltip,
      errorSummary,
    };
  }

  return {
    phase: 'active',
    label: countdownSec !== null ? `${countdownSec}s` : `${intervalSec}s`,
    detail: syncStatus && !syncStatus.enabled ? 'PR off' : '',
    actionLabel: 'Refresh board and sync merged PRs now',
    countdownSec,
    progressPct,
    tooltip,
    errorSummary: null,
  };
};
