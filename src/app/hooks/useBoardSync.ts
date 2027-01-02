import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { DEFAULT_AGENT_COMMAND } from '../../shared/cli-args/cli-args';
import {
  AUTO_REFRESH_INTERVAL_MS,
  DEFAULT_MAX_CONCURRENT_CARDS,
  type BoardState,
  type Card,
  type LocalModelsState,
  type RepoConfig,
  type SyncStatus,
} from '../../shared/types';
import { fetchBoardStateApi, syncBoardNowApi } from '../api/boardApi';
import { computePickupDisplayState } from '../pickup-state/pickup-state';
import {
  computeRefreshDisplayState,
  formatSyncNotice,
} from '../refresh-state/refresh-state';

import { useBoardCardActions } from './useBoardCardActions';
import { useBoardWebSocket } from './useBoardWebSocket';

const MIN_REFRESH_PULSE_MS = 350;

export const useBoardSync = () => {
  const [state, setState] = useState<BoardState>({
    config: {
      repoPath: '',
      repoPrompt: '',
      agentCommand: DEFAULT_AGENT_COMMAND,
      agentModel: '',
      autoPickDelaySec: 5,
      autoPickupPaused: false,
      maxConcurrentCards: DEFAULT_MAX_CONCURRENT_CARDS,
      requirePlanApproval: true,
    },
    cards: [],
  });
  const [connected, setConnected] = useState(false);
  const [autoRefreshEnabled, setAutoRefreshEnabled] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);
  const [nextRefreshAt, setNextRefreshAt] = useState<number | null>(
    () => Date.now() + AUTO_REFRESH_INTERVAL_MS,
  );
  const [pollResetKey, setPollResetKey] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [lastFetchError, setLastFetchError] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [recentSyncNotice, setRecentSyncNotice] = useState<string | null>(null);

  const stateVersionRef = useRef(0);
  const lastMergedNoticeKeyRef = useRef<string | null>(null);
  const refreshPulseTimerRef = useRef<number | undefined>(undefined);
  const effectiveIntervalMs =
    syncStatus && syncStatus.enabled && syncStatus.intervalMs > 0
      ? syncStatus.intervalMs
      : AUTO_REFRESH_INTERVAL_MS;
  const effectiveIntervalMsRef = useRef(effectiveIntervalMs);
  useEffect(() => {
    effectiveIntervalMsRef.current = effectiveIntervalMs;
  }, [effectiveIntervalMs]);

  const applyCardUpdate = useCallback((updated: Card) => {
    stateVersionRef.current += 1;
    setState((prev) => ({
      ...prev,
      cards: prev.cards.map((c) => {
        if (c.id !== updated.id) return c;
        const prevMs = Date.parse(c.updatedAt);
        const nextMs = Date.parse(updated.updatedAt);
        if (!Number.isNaN(prevMs) && !Number.isNaN(nextMs) && nextMs < prevMs) {
          return c;
        }
        return updated;
      }),
    }));
    setLastUpdatedAt(new Date());
  }, []);

  const hasRunningCard = state.cards.some((c) => c.agentStatus === 'running');

  useEffect(() => {
    if (!hasRunningCard || autoRefreshEnabled) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [hasRunningCard, autoRefreshEnabled]);

  const applySyncStatus = useCallback((next: SyncStatus | undefined) => {
    if (!next) return;
    setSyncStatus(next);
    const notice = formatSyncNotice(next);
    if (notice && next.lastCompletedAt) {
      const movedIds = [
        ...(next.lastMergedCardIds ?? []),
        ...(next.lastClosedCardIds ?? []),
      ].join(',');
      const key = `${next.lastCompletedAt}:${movedIds}`;
      if (lastMergedNoticeKeyRef.current !== key) {
        lastMergedNoticeKeyRef.current = key;
        setRecentSyncNotice(notice);
      }
    }
  }, []);

  const endRefreshPulse = useCallback((startedAt: number) => {
    const elapsed = Date.now() - startedAt;
    const remaining = Math.max(0, MIN_REFRESH_PULSE_MS - elapsed);
    if (refreshPulseTimerRef.current !== undefined) {
      window.clearTimeout(refreshPulseTimerRef.current);
    }
    if (remaining === 0) {
      setIsRefreshing(false);
    } else {
      refreshPulseTimerRef.current = window.setTimeout(() => {
        setIsRefreshing(false);
        refreshPulseTimerRef.current = undefined;
      }, remaining);
    }
  }, []);

  const fetchState = useCallback(async () => {
    const requestVersion = stateVersionRef.current;
    const startedAt = Date.now();
    setIsRefreshing(true);
    try {
      const result = await fetchBoardStateApi();
      if (!result.ok) {
        setLastFetchError(result.error);
        return;
      }
      if (requestVersion !== stateVersionRef.current) return;
      setState(result.data);
      applySyncStatus(result.data.syncStatus);
      setLastUpdatedAt(new Date());
      setLastFetchError(null);
    } catch (err) {
      console.error(err);
      setLastFetchError(err instanceof Error ? err.message : 'Network error');
    } finally {
      endRefreshPulse(startedAt);
      if (autoRefreshEnabled) {
        setNextRefreshAt(Date.now() + effectiveIntervalMsRef.current);
      }
    }
  }, [applySyncStatus, autoRefreshEnabled, endRefreshPulse]);

  const syncNow = useCallback(async () => {
    const startedAt = Date.now();
    setSyncing(true);
    setIsRefreshing(true);
    try {
      const result = await syncBoardNowApi();
      if (!result.ok) {
        setLastFetchError(result.error);
        return;
      }
      if (result.state) {
        stateVersionRef.current += 1;
        setState(result.state);
        applySyncStatus(result.syncStatus ?? result.state.syncStatus);
      } else {
        applySyncStatus(result.syncStatus);
      }
      setLastUpdatedAt(new Date());
      setLastFetchError(null);
    } catch (err) {
      console.error(err);
      setLastFetchError(
        err instanceof Error ? err.message : 'Sync request failed',
      );
    } finally {
      setSyncing(false);
      endRefreshPulse(startedAt);
      if (autoRefreshEnabled) {
        setNextRefreshAt(Date.now() + effectiveIntervalMsRef.current);
        setPollResetKey((prev) => prev + 1);
      }
    }
  }, [applySyncStatus, autoRefreshEnabled, endRefreshPulse]);

  useEffect(() => {
    return () => {
      if (refreshPulseTimerRef.current !== undefined) {
        window.clearTimeout(refreshPulseTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!recentSyncNotice) return;
    const timer = window.setTimeout(() => setRecentSyncNotice(null), 8000);
    return () => window.clearTimeout(timer);
  }, [recentSyncNotice]);

  useEffect(() => {
    if (!autoRefreshEnabled) return;
    const id = window.setTimeout(() => void fetchState(), 0);
    return () => window.clearTimeout(id);
  }, [autoRefreshEnabled, fetchState]);

  useEffect(() => {
    if (!autoRefreshEnabled) {
      const id = window.setTimeout(() => setNextRefreshAt(null), 0);
      return () => window.clearTimeout(id);
    }
    const initTimer = window.setTimeout(
      () => setNextRefreshAt(Date.now() + effectiveIntervalMs),
      0,
    );
    const pollTimer = window.setInterval(
      () => void fetchState(),
      effectiveIntervalMs,
    );
    const tickTimer = window.setInterval(() => setNowMs(Date.now()), 250);
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') void fetchState();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(pollTimer);
      window.clearInterval(tickTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [autoRefreshEnabled, effectiveIntervalMs, pollResetKey, fetchState]);

  const handleWsConnectionChange = useCallback((isConnected: boolean) => {
    setConnected(isConnected);
    if (isConnected) {
      setLastFetchError(null);
    }
  }, []);

  const handleWsStateMessage = useCallback(
    (nextState: BoardState) => {
      stateVersionRef.current += 1;
      setState(nextState);
      applySyncStatus(nextState.syncStatus);
      setLastUpdatedAt(new Date());
      setLastFetchError(null);
    },
    [applySyncStatus],
  );

  const handleWsSyncMessage = useCallback(
    (nextSync: SyncStatus) => {
      applySyncStatus(nextSync);
      if (!nextSync.inFlight && nextSync.lastCompletedAt) {
        setLastUpdatedAt(new Date(nextSync.lastCompletedAt));
      }
    },
    [applySyncStatus],
  );

  useBoardWebSocket({
    onConnectionChange: handleWsConnectionChange,
    onStateMessage: handleWsStateMessage,
    onSyncMessage: handleWsSyncMessage,
  });

  const refreshDisplay = useMemo(
    () =>
      computeRefreshDisplayState({
        connected,
        autoRefreshEnabled,
        isRefreshing: isRefreshing || syncing,
        lastUpdatedAt,
        nextRefreshAt,
        nowMs,
        intervalMs: effectiveIntervalMs,
        syncStatus,
        lastFetchError,
      }),
    [
      connected,
      autoRefreshEnabled,
      isRefreshing,
      syncing,
      lastUpdatedAt,
      nextRefreshAt,
      nowMs,
      effectiveIntervalMs,
      syncStatus,
      lastFetchError,
    ],
  );

  const pickupDisplay = useMemo(
    () =>
      computePickupDisplayState({
        autoPickupPaused: Boolean(state.config.autoPickupPaused),
        cards: state.cards,
      }),
    [state.config.autoPickupPaused, state.cards],
  );

  const {
    togglingPickup,
    togglingPlanApproval,
    resolvingCardIds,
    cardActionError,
    setCardActionError,
    toggleAutoPickup,
    togglePlanApproval,
    moveCard,
    stopAgent,
    resolveConflictFromCard,
  } = useBoardCardActions({
    stateVersionRef,
    setState,
    setLastFetchError,
    applyCardUpdate,
  });

  const applyConfigUpdate = useCallback((config: RepoConfig) => {
    stateVersionRef.current += 1;
    setState((prev) => ({ ...prev, config }));
  }, []);

  const applyLocalModelsUpdate = useCallback(
    (localModels: LocalModelsState, nextState?: BoardState) => {
      stateVersionRef.current += 1;
      setState((prev) => (nextState ? nextState : { ...prev, localModels }));
    },
    [],
  );

  return {
    state,
    connected,
    autoRefreshEnabled,
    setAutoRefreshEnabled,
    nowMs,
    syncStatus,
    syncing,
    togglingPickup,
    togglingPlanApproval,
    recentSyncNotice,
    setRecentSyncNotice,
    resolvingCardIds,
    cardActionError,
    setCardActionError,
    refreshDisplay,
    pickupDisplay,
    applyCardUpdate,
    applyConfigUpdate,
    applyLocalModelsUpdate,
    applySyncStatus,
    syncNow,
    toggleAutoPickup,
    togglePlanApproval,
    moveCard,
    stopAgent,
    resolveConflictFromCard,
  };
};
