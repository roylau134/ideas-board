import type { Card, SyncStatus } from './types.js';
import { parseGithubPrUrl, resolveCardPrUrl } from './pr.js';

export type RefreshPhase = 'syncing' | 'active' | 'paused' | 'error' | 'offline';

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

export function extractPrNumber(prUrl?: string): number | null {
  if (!prUrl) return null;
  return parseGithubPrUrl(prUrl)?.number ?? null;
}

export function isCardMissingPrLink(
  card: Pick<Card, 'column' | 'prUrl'> & Partial<Pick<Card, 'comments'>>,
): boolean {
  if (card.column !== 'pr_review') return false;
  const resolved = resolveCardPrUrl({
    prUrl: card.prUrl,
    comments: card.comments ?? [],
  });
  return extractPrNumber(resolved) === null;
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
