import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { setFileScope } from '@vanilla-extract/css/fileScope';
import { BraidTestProvider } from 'braid-design-system/test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  AUTO_REFRESH_INTERVAL_MS,
  type SyncStatus,
} from '../../shared/types.js';

import { computeRefreshDisplayState } from './refresh-state.js';

setFileScope('refresh-state-test');
const [{ default: App }, { RefreshControl }] = await Promise.all([
  import('../App/App.js'),
  import('../components/RefreshControl/RefreshControl.js'),
]);

const makeSyncStatus = (overrides?: Partial<SyncStatus>): SyncStatus => {
  return {
    enabled: true,
    intervalMs: AUTO_REFRESH_INTERVAL_MS,
    status: 'ok',
    inFlight: false,
    lastStartedAt: '2026-12-28T02:30:00.000Z',
    lastCompletedAt: '2026-12-28T02:30:00.200Z',
    nextSyncAt: '2026-12-28T02:30:30.200Z',
    checkedRepos: 1,
    trackedPrCards: 3,
    untrackedPrReviewCards: 0,
    lastMergedCount: 0,
    lastMergedCardIds: [],
    errors: [],
    ...overrides,
  };
};

describe('auto-refresh visual state helpers', () => {
  const locale = 'en-US';
  const baseNow = Date.parse('2026-12-28T02:30:06.000Z');

  it('defaults AUTO_REFRESH_INTERVAL_MS to 30 seconds', () => {
    assert.equal(AUTO_REFRESH_INTERVAL_MS, 30_000);
  });

  it('shows compact syncing phase while server PR sync or client refresh is in flight', () => {
    const serverSyncing = computeRefreshDisplayState({
      connected: true,
      autoRefreshEnabled: true,
      isRefreshing: false,
      lastUpdatedAt: new Date(baseNow - 1000),
      nextRefreshAt: baseNow + 24_000,
      nowMs: baseNow,
      intervalMs: AUTO_REFRESH_INTERVAL_MS,
      syncStatus: makeSyncStatus({ inFlight: true, status: 'syncing' }),
      lastFetchError: null,
      locale,
    });
    assert.equal(serverSyncing.phase, 'syncing');
    assert.equal(serverSyncing.label, 'Syncing...');
    assert.equal(serverSyncing.detail, '');
    assert.equal(serverSyncing.progressPct, 100);
    assert.match(
      serverSyncing.tooltip,
      /Refreshing board & syncing merged PRs/,
    );
    assert.match(serverSyncing.tooltip, /PR merge auto-sync: Running now/);

    const clientRefreshing = computeRefreshDisplayState({
      connected: true,
      autoRefreshEnabled: true,
      isRefreshing: true,
      lastUpdatedAt: null,
      nextRefreshAt: null,
      nowMs: baseNow,
      intervalMs: AUTO_REFRESH_INTERVAL_MS,
      syncStatus: makeSyncStatus({ inFlight: false }),
      lastFetchError: null,
      locale,
    });
    assert.equal(clientRefreshing.phase, 'syncing');
    assert.equal(clientRefreshing.label, 'Refreshing...');
    assert.equal(clientRefreshing.detail, '');
  });

  it('computes compact 30s active countdown, progress bar, and full diagnostics in tooltip', () => {
    const state = computeRefreshDisplayState({
      connected: true,
      autoRefreshEnabled: true,
      isRefreshing: false,
      lastUpdatedAt: new Date(baseNow - 6000),
      nextRefreshAt: baseNow + 24_000,
      nowMs: baseNow,
      intervalMs: AUTO_REFRESH_INTERVAL_MS,
      syncStatus: makeSyncStatus({
        trackedPrCards: 4,
        untrackedPrReviewCards: 2,
        lastMergedCount: 1,
        lastClosedCount: 2,
      }),
      lastFetchError: null,
      locale,
    });

    assert.equal(state.phase, 'active');
    assert.equal(state.label, '24s');
    assert.equal(state.detail, '');
    assert.equal(state.actionLabel, 'Refresh board and sync merged PRs now');
    assert.equal(state.countdownSec, 24);
    assert.equal(state.progressPct, 20);
    assert.equal(state.errorSummary, null);
    assert.match(state.tooltip, /Click to refresh board & sync merged PRs now/);
    assert.match(state.tooltip, /Board auto-refresh: Active \(every 30s\)/);
    assert.match(state.tooltip, /Tracked PR cards: 4 \(1 repo\)/);
    assert.match(state.tooltip, /PR Review cards missing PR link: 2/);
    assert.match(state.tooltip, /Last sync moved 1 merged PR\(s\) to Done/);
    assert.match(state.tooltip, /Last sync moved 2 closed PR\(s\) to Triage/);
  });

  it('indicates compactly when server-side PR sync is disabled while client polling is active', () => {
    const state = computeRefreshDisplayState({
      connected: true,
      autoRefreshEnabled: true,
      isRefreshing: false,
      lastUpdatedAt: new Date(baseNow),
      nextRefreshAt: baseNow + AUTO_REFRESH_INTERVAL_MS,
      nowMs: baseNow,
      intervalMs: AUTO_REFRESH_INTERVAL_MS,
      syncStatus: makeSyncStatus({
        enabled: false,
        intervalMs: 0,
        status: 'disabled',
      }),
      lastFetchError: null,
      locale,
    });

    assert.equal(state.phase, 'active');
    assert.equal(state.label, '30s');
    assert.equal(state.detail, 'PR off');
    assert.match(state.tooltip, /PR merge auto-sync: Disabled on server/);
  });

  it('shows compact paused state when user pauses auto-refresh', () => {
    const state = computeRefreshDisplayState({
      connected: true,
      autoRefreshEnabled: false,
      isRefreshing: false,
      lastUpdatedAt: new Date(baseNow),
      nextRefreshAt: null,
      nowMs: baseNow,
      intervalMs: AUTO_REFRESH_INTERVAL_MS,
      syncStatus: makeSyncStatus(),
      lastFetchError: null,
      locale,
    });

    assert.equal(state.phase, 'paused');
    assert.equal(state.label, 'Paused');
    assert.equal(state.detail, '');
    assert.equal(state.countdownSec, null);
    assert.equal(state.progressPct, 0);
    assert.match(state.actionLabel, /click to refresh now/i);
    assert.match(state.tooltip, /Board auto-refresh: Paused/);
    assert.match(state.tooltip, /Last board update:/);
  });

  it('surfaces server PR sync errors compactly with full details in errorSummary and tooltip', () => {
    const state = computeRefreshDisplayState({
      connected: true,
      autoRefreshEnabled: true,
      isRefreshing: false,
      lastUpdatedAt: new Date(baseNow),
      nextRefreshAt: baseNow + 12_000,
      nowMs: baseNow,
      intervalMs: AUTO_REFRESH_INTERVAL_MS,
      syncStatus: makeSyncStatus({
        status: 'error',
        errors: [
          { repo: 'roylau134/ideas-board', message: 'gh auth token expired' },
        ],
      }),
      lastFetchError: null,
      locale,
    });

    assert.equal(state.phase, 'error');
    assert.equal(state.label, 'Sync err');
    assert.equal(state.detail, '12s');
    assert.equal(
      state.errorSummary,
      'roylau134/ideas-board: gh auth token expired',
    );
    assert.match(
      state.tooltip,
      /Error: roylau134\/ideas-board: gh auth token expired/,
    );
  });

  it('surfaces offline state when WebSocket is disconnected and fetch fails', () => {
    const state = computeRefreshDisplayState({
      connected: false,
      autoRefreshEnabled: true,
      isRefreshing: false,
      lastUpdatedAt: null,
      nextRefreshAt: baseNow + 18_000,
      nowMs: baseNow,
      intervalMs: AUTO_REFRESH_INTERVAL_MS,
      syncStatus: null,
      lastFetchError: 'Failed to fetch',
      locale,
    });

    assert.equal(state.phase, 'offline');
    assert.equal(state.label, 'Offline');
    assert.equal(state.detail, '18s');
    assert.equal(state.errorSummary, 'Failed to fetch');
  });

  it('clamps countdown and progress percentage safely at 30s time boundaries', () => {
    const overdue = computeRefreshDisplayState({
      connected: true,
      autoRefreshEnabled: true,
      isRefreshing: false,
      lastUpdatedAt: new Date(baseNow),
      nextRefreshAt: baseNow - 2000,
      nowMs: baseNow,
      intervalMs: AUTO_REFRESH_INTERVAL_MS,
      syncStatus: makeSyncStatus(),
      lastFetchError: null,
      locale,
    });
    assert.equal(overdue.countdownSec, 1);
    assert.equal(overdue.progressPct, 100);

    const farFuture = computeRefreshDisplayState({
      connected: true,
      autoRefreshEnabled: true,
      isRefreshing: false,
      lastUpdatedAt: new Date(baseNow),
      nextRefreshAt: baseNow + 90_000,
      nowMs: baseNow,
      intervalMs: AUTO_REFRESH_INTERVAL_MS,
      syncStatus: makeSyncStatus(),
      lastFetchError: null,
      locale,
    });
    assert.equal(farFuture.countdownSec, 30);
    assert.equal(farFuture.progressPct, 0);
  });
});

describe('RefreshControl and RHS header layout', () => {
  const baseNow = Date.parse('2026-12-28T02:30:06.000Z');

  it('renders a compact merged refresh + auto-update control across active, syncing, paused, and error phases', () => {
    const activeDisplay = computeRefreshDisplayState({
      connected: true,
      autoRefreshEnabled: true,
      isRefreshing: false,
      lastUpdatedAt: new Date(baseNow - 6000),
      nextRefreshAt: baseNow + 24_000,
      nowMs: baseNow,
      intervalMs: AUTO_REFRESH_INTERVAL_MS,
      syncStatus: makeSyncStatus(),
      lastFetchError: null,
      locale: 'en-US',
    });

    const activeHtml = renderToStaticMarkup(
      createElement(RefreshControl, {
        display: activeDisplay,
        autoRefreshEnabled: true,
        disabled: false,
        onRefreshNow: () => {},
        onToggleAutoRefresh: () => {},
      }),
    );

    assert.match(activeHtml, /data-testid="refresh-pill"/);
    assert.match(activeHtml, /data-phase="active"/);
    assert.match(activeHtml, /data-testid="refresh-trigger-btn"/);
    assert.match(activeHtml, />24s<\/span>/);
    assert.match(activeHtml, /aria-label="Pause auto-refresh"/);
    assert.match(activeHtml, /aria-pressed="false"/);
    assert.match(activeHtml, /width:20%/);
    assert.doesNotMatch(activeHtml, /<button[^>]*disabled/);

    const syncingDisplay = computeRefreshDisplayState({
      connected: true,
      autoRefreshEnabled: true,
      isRefreshing: true,
      lastUpdatedAt: new Date(baseNow),
      nextRefreshAt: baseNow + 24_000,
      nowMs: baseNow,
      intervalMs: AUTO_REFRESH_INTERVAL_MS,
      syncStatus: makeSyncStatus({ inFlight: true, status: 'syncing' }),
      lastFetchError: null,
      locale: 'en-US',
    });

    const syncingHtml = renderToStaticMarkup(
      createElement(RefreshControl, {
        display: syncingDisplay,
        autoRefreshEnabled: true,
        disabled: true,
        onRefreshNow: () => {},
        onToggleAutoRefresh: () => {},
      }),
    );

    assert.match(syncingHtml, /data-testid="refresh-pill"/);
    assert.match(syncingHtml, /data-phase="syncing"/);
    assert.match(syncingHtml, />Syncing\.\.\.<\/span>/);
    assert.match(
      syncingHtml,
      /<button[^>]*data-testid="refresh-trigger-btn"[^>]*disabled/,
    );

    const pausedDisplay = computeRefreshDisplayState({
      connected: true,
      autoRefreshEnabled: false,
      isRefreshing: false,
      lastUpdatedAt: new Date(baseNow),
      nextRefreshAt: null,
      nowMs: baseNow,
      intervalMs: AUTO_REFRESH_INTERVAL_MS,
      syncStatus: makeSyncStatus(),
      lastFetchError: null,
      locale: 'en-US',
    });

    const pausedHtml = renderToStaticMarkup(
      createElement(RefreshControl, {
        display: pausedDisplay,
        autoRefreshEnabled: false,
        disabled: false,
        onRefreshNow: () => {},
        onToggleAutoRefresh: () => {},
      }),
    );

    assert.match(pausedHtml, /data-testid="refresh-pill"/);
    assert.match(pausedHtml, /data-phase="paused"/);
    assert.match(pausedHtml, />Paused<\/span>/);
    assert.match(pausedHtml, /aria-label="Resume auto-refresh"/);
    assert.match(pausedHtml, /aria-pressed="true"/);
    assert.doesNotMatch(pausedHtml, /<button[^>]*disabled/);

    const errorDisplay = computeRefreshDisplayState({
      connected: true,
      autoRefreshEnabled: true,
      isRefreshing: false,
      lastUpdatedAt: new Date(baseNow),
      nextRefreshAt: baseNow + 12_000,
      nowMs: baseNow,
      intervalMs: AUTO_REFRESH_INTERVAL_MS,
      syncStatus: makeSyncStatus({
        status: 'error',
        errors: [{ repo: 'roylau134/ideas-board', message: 'rate limited' }],
      }),
      lastFetchError: null,
      locale: 'en-US',
    });

    const errorHtml = renderToStaticMarkup(
      createElement(RefreshControl, {
        display: errorDisplay,
        autoRefreshEnabled: true,
        disabled: false,
        onRefreshNow: () => {},
        onToggleAutoRefresh: () => {},
      }),
    );

    assert.match(errorHtml, /data-testid="refresh-pill"/);
    assert.match(errorHtml, /data-phase="error"/);
    assert.match(errorHtml, />Sync err<\/span>/);
    assert.match(errorHtml, />12s<\/span>/);
  });

  it('places the merged compact refresh control in the header RHS and removes the duplicate Refresh button', () => {
    const html = renderToStaticMarkup(
      createElement(BraidTestProvider, null, createElement(App)),
    );
    const headerLeftMatch = html.match(
      /data-testid="header-left">([\s\S]*?)<\/div><div[^>]*data-testid="header-actions">/,
    );
    const headerActionsMatch = html.match(
      /data-testid="header-actions">([\s\S]*?)<\/div><\/header>/,
    );

    assert.ok(headerLeftMatch, 'expected header-left markup');
    assert.ok(headerActionsMatch, 'expected header-actions markup');

    const headerLeft = headerLeftMatch[1];
    const headerActions = headerActionsMatch[1];

    // Moved off LHS
    assert.doesNotMatch(headerLeft, /data-testid="refresh-pill"/);
    assert.doesNotMatch(headerLeft, /data-testid="refresh-trigger-btn"/);

    // Merged compact control lives on RHS with 30s default countdown
    assert.match(headerActions, /data-testid="refresh-pill"/);
    assert.match(headerActions, /data-phase="active"/);
    assert.match(headerActions, /data-testid="refresh-trigger-btn"/);
    assert.match(headerActions, /data-testid="refresh-toggle-btn"/);
    assert.match(headerActions, />30s<\/span>/);

    // No separate standalone Refresh button remains
    assert.doesNotMatch(
      headerActions,
      /<button[^>]*>[\s\S]*?Refresh<\/button>/,
    );
  });
});
