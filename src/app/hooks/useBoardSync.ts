import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  fetchBoardStateApi,
  moveCardApi,
  resolveCardConflictApi,
  setAutoPickupApi,
  stopCardAgentApi,
  syncBoardNowApi,
} from '../api/boardApi';
import { computePickupDisplayState } from '../pickup-state';
import { computeRefreshDisplayState, formatSyncNotice } from '../refresh-state';
import {
  AUTO_REFRESH_INTERVAL_MS,
  DEFAULT_MAX_CONCURRENT_CARDS,
  type BoardState,
  type Card,
  type ColumnId,
  type SyncStatus,
} from '../../shared/types';

const MIN_REFRESH_PULSE_MS = 350;
const WS_RECONNECT_MAX_DELAY_MS = 5000;

export function useBoardSync() {
  const [state, setState] = useState<BoardState>({
    config: {
      repoPath: '',
      repoPrompt: '',
      agentCommand: 'agy',
      autoPickDelaySec: 5,
      autoPickupPaused: false,
      maxConcurrentCards: DEFAULT_MAX_CONCURRENT_CARDS,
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
  const [togglingPickup, setTogglingPickup] = useState(false);
  const [recentSyncNotice, setRecentSyncNotice] = useState<string | null>(null);
  const [resolvingCardIds, setResolvingCardIds] = useState<Record<string, boolean>>({});
  const [cardActionError, setCardActionError] = useState<string | null>(null);

  const stateVersionRef = useRef(0);
  const lastMergedNoticeKeyRef = useRef<string | null>(null);
  const refreshPulseTimerRef = useRef<number | undefined>(undefined);
  const effectiveIntervalMs =
    syncStatus && syncStatus.enabled && syncStatus.intervalMs > 0
      ? syncStatus.intervalMs
      : AUTO_REFRESH_INTERVAL_MS;
  const effectiveIntervalMsRef = useRef(effectiveIntervalMs);
  effectiveIntervalMsRef.current = effectiveIntervalMs;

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
    setNowMs(Date.now());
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
      setLastFetchError(err instanceof Error ? err.message : 'Sync request failed');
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
    void fetchState();
  }, [autoRefreshEnabled, fetchState]);

  useEffect(() => {
    if (!autoRefreshEnabled) {
      setNextRefreshAt(null);
      return;
    }
    setNextRefreshAt(Date.now() + effectiveIntervalMs);
    const pollTimer = window.setInterval(() => void fetchState(), effectiveIntervalMs);
    const tickTimer = window.setInterval(() => setNowMs(Date.now()), 250);
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') void fetchState();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.clearInterval(pollTimer);
      window.clearInterval(tickTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [autoRefreshEnabled, effectiveIntervalMs, pollResetKey, fetchState]);

  useEffect(() => {
    let disposed = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | undefined;
    let reconnectDelayMs = 500;

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const connectWs = () => {
      if (disposed) return;
      ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      ws.onopen = () => {
        if (!disposed) {
          reconnectDelayMs = 500;
          setConnected(true);
          setLastFetchError(null);
        }
      };
      ws.onclose = () => {
        if (disposed) return;
        setConnected(false);
        const delay = reconnectDelayMs;
        reconnectDelayMs = Math.min(WS_RECONNECT_MAX_DELAY_MS, reconnectDelayMs * 2);
        reconnectTimer = window.setTimeout(connectWs, delay);
      };
      ws.onmessage = (ev) => {
        if (disposed) return;
        const msg = JSON.parse(ev.data) as
          | { type: 'state'; data: BoardState }
          | { type: 'sync'; data: SyncStatus };
        if (msg.type === 'state') {
          stateVersionRef.current += 1;
          setState(msg.data);
          applySyncStatus(msg.data.syncStatus);
          setLastUpdatedAt(new Date());
          setLastFetchError(null);
        } else if (msg.type === 'sync') {
          applySyncStatus(msg.data);
          if (!msg.data.inFlight && msg.data.lastCompletedAt) {
            setLastUpdatedAt(new Date(msg.data.lastCompletedAt));
          }
        }
      };
    };
    connectWs();

    return () => {
      disposed = true;
      if (reconnectTimer !== undefined) {
        window.clearTimeout(reconnectTimer);
      }
      ws?.close();
    };
  }, [applySyncStatus]);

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

  const toggleAutoPickup = useCallback(async (nextPaused: boolean) => {
    setTogglingPickup(true);
    try {
      const result = await setAutoPickupApi(nextPaused);
      if (!result.ok) {
        setLastFetchError(result.error);
        return;
      }
      if (result.data.config) {
        stateVersionRef.current += 1;
        setState((prev) => ({ ...prev, config: result.data.config }));
      }
      setLastFetchError(null);
    } catch (err) {
      console.error(err);
      setLastFetchError(err instanceof Error ? err.message : 'Failed to update LLM pickup state');
    } finally {
      setTogglingPickup(false);
    }
  }, []);

  const moveCard = useCallback(
    async (cardId: string, column: ColumnId) => {
      const updated = await moveCardApi(cardId, column);
      if (updated) {
        applyCardUpdate(updated);
      }
    },
    [applyCardUpdate],
  );

  const stopAgent = useCallback(async (cardId: string) => {
    await stopCardAgentApi(cardId);
  }, []);

  const resolveConflictFromCard = useCallback(
    async (cardId: string) => {
      setCardActionError(null);
      setResolvingCardIds((prev) => ({ ...prev, [cardId]: true }));
      try {
        const result = await resolveCardConflictApi(cardId);
        if (result.card) {
          applyCardUpdate(result.card);
        }
        if (!result.ok && result.error) {
          setCardActionError(result.error);
        }
      } catch {
        setCardActionError('Failed to start conflict resolution.');
      } finally {
        setResolvingCardIds((prev) => {
          if (!prev[cardId]) return prev;
          const next = { ...prev };
          delete next[cardId];
          return next;
        });
      }
    },
    [applyCardUpdate],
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
    recentSyncNotice,
    setRecentSyncNotice,
    resolvingCardIds,
    cardActionError,
    setCardActionError,
    refreshDisplay,
    pickupDisplay,
    applyCardUpdate,
    applySyncStatus,
    syncNow,
    toggleAutoPickup,
    moveCard,
    stopAgent,
    resolveConflictFromCard,
  };
}
