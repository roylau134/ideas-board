import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Ban,
  BotOff,
  CheckCircle2,
  Clock,
  ExternalLink,
  FolderGit2,
  GitMerge,
  Link2,
  MessageSquare,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Settings,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { formatLogTimestamp } from './date';
import { computePickupDisplayState } from './pickup-state';
import { formatBytes, getAgentProgressSummary } from '../shared/progress';
import {
  type CardSyncFeedback,
  type CardSyncResultSummary,
  computeRefreshDisplayState,
  extractPrNumber,
  formatCardSyncFeedback,
  formatSyncNotice,
  getPrStatusBadge,
  hasPrConflict,
  isCardMissingPrLink,
} from './refresh-state';
import {
  getAgentTaskModeLabel,
  getCardResolveConflictButtonState,
  getCardStatusBadge,
  getResolveConflictButtonState,
  getResolveConflictFeedbackState,
  isResolvingConflict,
} from './resolve-conflict';
import {
  AUTO_REFRESH_INTERVAL_MS,
  BoardState,
  Card,
  COLUMNS,
  ColumnId,
  DEFAULT_NEW_CARD_COLUMN,
  isTerminalColumn,
  PickupToggleResponse,
  RepoConfig,
  SyncStatus,
} from '../shared/types';

const MIN_REFRESH_PULSE_MS = 350;

export default function App() {
  const [state, setState] = useState<BoardState>({
    config: {
      repoPath: '',
      repoPrompt: '',
      agentCommand: 'agy',
      autoPickDelaySec: 5,
      autoPickupPaused: false,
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
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [lastFetchError, setLastFetchError] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [togglingPickup, setTogglingPickup] = useState(false);
  const [recentSyncNotice, setRecentSyncNotice] = useState<string | null>(null);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showNewCard, setShowNewCard] = useState(false);
  const [draggedCardId, setDraggedCardId] = useState<string | null>(null);
  const [resolvingCardIds, setResolvingCardIds] = useState<Record<string, boolean>>({});
  const [cardActionError, setCardActionError] = useState<string | null>(null);
  const stateVersionRef = useRef(0);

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

  const lastMergedNoticeKeyRef = useRef<string | null>(null);
  const refreshPulseTimerRef = useRef<number | undefined>(undefined);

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
      const res = await fetch('/api/state');
      if (!res.ok) {
        setLastFetchError(`Server responded with ${res.status}`);
        return;
      }
      const data = (await res.json()) as BoardState;
      if (requestVersion !== stateVersionRef.current) return;
      setState(data);
      applySyncStatus(data.syncStatus);
      setLastUpdatedAt(new Date());
      setLastFetchError(null);
    } catch (err) {
      console.error(err);
      setLastFetchError(err instanceof Error ? err.message : 'Network error');
    } finally {
      endRefreshPulse(startedAt);
      if (autoRefreshEnabled) {
        setNextRefreshAt(Date.now() + AUTO_REFRESH_INTERVAL_MS);
      }
    }
  }, [applySyncStatus, autoRefreshEnabled, endRefreshPulse]);

  const syncNow = useCallback(async () => {
    const startedAt = Date.now();
    setSyncing(true);
    setIsRefreshing(true);
    try {
      const res = await fetch('/api/sync', { method: 'POST' });
      if (!res.ok) {
        setLastFetchError(`Sync failed (${res.status})`);
        return;
      }
      const payload = (await res.json()) as { state?: BoardState; syncStatus?: SyncStatus };
      if (payload.state) {
        stateVersionRef.current += 1;
        setState(payload.state);
        applySyncStatus(payload.syncStatus ?? payload.state.syncStatus);
      } else {
        applySyncStatus(payload.syncStatus);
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
        setNextRefreshAt(Date.now() + AUTO_REFRESH_INTERVAL_MS);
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
    if (!autoRefreshEnabled) {
      setNextRefreshAt(null);
      return;
    }

    setNextRefreshAt(Date.now() + AUTO_REFRESH_INTERVAL_MS);
    void fetchState();

    const pollTimer = window.setInterval(() => {
      void fetchState();
    }, AUTO_REFRESH_INTERVAL_MS);

    const tickTimer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 250);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void fetchState();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.clearInterval(pollTimer);
      window.clearInterval(tickTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [autoRefreshEnabled, fetchState]);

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
        reconnectDelayMs = Math.min(AUTO_REFRESH_INTERVAL_MS, reconnectDelayMs * 2);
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

  const effectiveIntervalMs =
    syncStatus && syncStatus.enabled && syncStatus.intervalMs > 0
      ? syncStatus.intervalMs
      : AUTO_REFRESH_INTERVAL_MS;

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
      const res = await fetch('/api/pickup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paused: nextPaused }),
      });
      if (!res.ok) {
        setLastFetchError(`Failed to update LLM pickup state (${res.status})`);
        return;
      }
      const data = (await res.json()) as PickupToggleResponse;
      if (data.config) {
        stateVersionRef.current += 1;
        setState((prev) => ({ ...prev, config: data.config }));
      }
      setLastFetchError(null);
    } catch (err) {
      console.error(err);
      setLastFetchError(err instanceof Error ? err.message : 'Failed to update LLM pickup state');
    } finally {
      setTogglingPickup(false);
    }
  }, []);

  const selectedCard = state.cards.find((c) => c.id === selectedCardId) ?? null;

  async function moveCard(cardId: string, column: ColumnId) {
    const res = await fetch(`/api/cards/${cardId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ column }),
    });
    if (res.ok) {
      const updated = (await res.json()) as Card;
      applyCardUpdate(updated);
    }
  }

  async function stopAgent(cardId: string) {
    await fetch(`/api/cards/${cardId}/stop`, { method: 'POST' });
  }

  async function resolveConflictFromCard(cardId: string) {
    setCardActionError(null);
    setResolvingCardIds((prev) => ({ ...prev, [cardId]: true }));
    try {
      const res = await fetch(`/api/cards/${cardId}/resolve-conflict`, { method: 'POST' });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        card?: Card;
      };
      if (data.card) {
        applyCardUpdate(data.card);
      }
      if (!res.ok) {
        setCardActionError(data.error ?? `Failed to start conflict resolution (${res.status}).`);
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
  }

  return (
    <div className="app">
      <header className="header">
        <div className="header-left">
          <h1 className="header-title">Ideas Board</h1>
          <span className={`badge ${connected ? '' : 'offline'}`}>
            {connected ? 'Live' : 'Disconnected'}
          </span>
          <div
            className={`refresh-pill refresh-${refreshDisplay.phase}`}
            title={refreshDisplay.tooltip}
            role="status"
            aria-live="polite"
          >
            <span className="refresh-pill-content">
              {refreshDisplay.phase === 'syncing' ? (
                <RefreshCw size={13} className="spin" />
              ) : refreshDisplay.phase === 'error' || refreshDisplay.phase === 'offline' ? (
                <AlertTriangle size={13} />
              ) : refreshDisplay.phase === 'paused' ? (
                <Pause size={13} />
              ) : (
                <span className="refresh-dot" />
              )}
              <span className="refresh-label">{refreshDisplay.label}</span>
              <span className="refresh-detail">{refreshDisplay.detail}</span>
              <button
                type="button"
                className="refresh-toggle-btn"
                onClick={() => setAutoRefreshEnabled((prev) => !prev)}
                title={autoRefreshEnabled ? 'Pause auto-refresh' : 'Resume auto-refresh'}
                aria-label={autoRefreshEnabled ? 'Pause auto-refresh' : 'Resume auto-refresh'}
              >
                {autoRefreshEnabled ? <Pause size={11} /> : <Play size={11} />}
              </button>
            </span>
            <span className="refresh-progress-track" aria-hidden="true">
              <span
                className="refresh-progress-fill"
                style={{ width: `${refreshDisplay.progressPct}%` }}
              />
            </span>
          </div>
          <button className="repo-pill" onClick={() => setShowSettings(true)}>
            <FolderGit2 size={15} />
            <span>{state.config.repoPath || 'Set local repo path...'}</span>
          </button>
        </div>

        <div className="header-actions">
          <button
            type="button"
            className={`btn ${pickupDisplay.paused ? 'btn-warning' : ''}`}
            onClick={() => void toggleAutoPickup(!pickupDisplay.paused)}
            disabled={togglingPickup}
            title={pickupDisplay.headerButtonTitle}
            aria-pressed={pickupDisplay.paused}
          >
            {pickupDisplay.paused ? <Play size={15} /> : <BotOff size={15} />}
            {pickupDisplay.headerButtonLabel}
          </button>
          <button
            className="btn"
            onClick={() => void syncNow()}
            disabled={syncing || syncStatus?.inFlight}
            title="Refresh board and sync merged PRs now"
          >
            <RefreshCw size={15} className={syncing || syncStatus?.inFlight ? 'spin' : ''} />
            {syncing || syncStatus?.inFlight ? 'Syncing...' : 'Refresh'}
          </button>
          <button className="btn" onClick={() => setShowSettings(true)}>
            <Settings size={15} />
            Repo Settings
          </button>
          <button className="btn btn-primary" onClick={() => setShowNewCard(true)}>
            <Plus size={15} />
            New Card
          </button>
        </div>
      </header>

      {pickupDisplay.paused && pickupDisplay.bannerText && (
        <div className="sync-banner sync-banner-warning" role="status">
          <div className="sync-banner-text">
            <BotOff size={15} />
            <span>
              <strong>LLM auto-pickup paused:</strong> {pickupDisplay.bannerText}
            </span>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-warning"
            onClick={() => void toggleAutoPickup(false)}
            disabled={togglingPickup}
          >
            <Play size={13} />
            Resume Pickup
          </button>
        </div>
      )}

      {refreshDisplay.errorSummary && (
        <div className="sync-banner sync-banner-error" role="alert">
          <div className="sync-banner-text">
            <AlertTriangle size={15} />
            <span>
              <strong>PR auto-sync error:</strong> {refreshDisplay.errorSummary}
            </span>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void syncNow()}
            disabled={syncing || syncStatus?.inFlight}
          >
            <RefreshCw size={13} className={syncing || syncStatus?.inFlight ? 'spin' : ''} />
            Retry Sync
          </button>
        </div>
      )}

      {cardActionError && (
        <div className="sync-banner sync-banner-error" role="alert">
          <div className="sync-banner-text">
            <AlertTriangle size={15} />
            <span>
              <strong>Resolve conflict failed:</strong> {cardActionError}
            </span>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setCardActionError(null)}
            aria-label="Dismiss resolve conflict error"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {recentSyncNotice && (
        <div className="sync-banner sync-banner-success" role="status">
          <div className="sync-banner-text">
            <CheckCircle2 size={15} />
            <span>{recentSyncNotice}</span>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setRecentSyncNotice(null)}
            aria-label="Dismiss sync notice"
          >
            <X size={13} />
          </button>
        </div>
      )}

      <main className="board">
        {COLUMNS.map((col) => {
          const cards = state.cards.filter((c) => c.column === col.id);
          const untrackedCount =
            col.id === 'pr_review' ? cards.filter((c) => isCardMissingPrLink(c)).length : 0;

          const isTodoPaused = col.id === 'todo' && pickupDisplay.paused;
          const isCancelledCol = col.id === 'cancelled';

          return (
            <section
              key={col.id}
              className={`column ${isTodoPaused ? 'column-pickup-paused' : ''} ${isCancelledCol ? 'column-cancelled' : ''}`}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (draggedCardId) {
                  void moveCard(draggedCardId, col.id);
                  setDraggedCardId(null);
                }
              }}
            >
              <div className="column-header" title={col.description}>
                <span className="column-title">
                  {isCancelledCol && <Ban size={13} className="column-title-icon" aria-hidden="true" />}
                  {col.title}
                </span>
                <span className="column-header-meta">
                  {col.id === 'todo' && (
                    <button
                      type="button"
                      className={`column-pickup-btn ${pickupDisplay.paused ? 'paused' : ''}`}
                      onClick={() => void toggleAutoPickup(!pickupDisplay.paused)}
                      disabled={togglingPickup}
                      title={pickupDisplay.todoColumnTitle}
                      aria-pressed={pickupDisplay.paused}
                    >
                      {pickupDisplay.paused ? <Play size={10} /> : <Pause size={10} />}
                      {pickupDisplay.todoColumnLabel}
                    </button>
                  )}
                  {col.id === 'pr_review' && cards.length > 0 && (
                    <button
                      type="button"
                      className="column-sync-btn"
                      onClick={() => void syncNow()}
                      disabled={syncing || syncStatus?.inFlight}
                      title="Check PR status and auto-move merged/closed cards"
                    >
                      <RefreshCw size={11} className={syncing || syncStatus?.inFlight ? 'spin' : ''} />
                      Sync
                    </button>
                  )}
                  {untrackedCount > 0 && (
                    <span
                      className="column-warning-pill"
                      title={`${untrackedCount} card${untrackedCount === 1 ? '' : 's'} missing a GitHub PR URL — link a PR so auto-refresh can move merged cards to Done`}
                    >
                      {untrackedCount} no PR
                    </span>
                  )}
                  <span className="column-count">{cards.length}</span>
                </span>
              </div>
              <div className="column-body">
                {cards.map((card) => {
                  const prNumber = extractPrNumber(card.prUrl);
                  const missingPrLink = isCardMissingPrLink(card);
                  const prStatusBadge = getPrStatusBadge(card.prStatus);
                  const cardHasConflict = hasPrConflict(card);
                  const resolvingFromCard = Boolean(resolvingCardIds[card.id]);
                  const statusBadge = getCardStatusBadge(card, {
                    resolvingStarting: resolvingFromCard,
                  });
                  const cardResolveButton = getCardResolveConflictButtonState({
                    card,
                    isRequesting: resolvingFromCard,
                  });
                  const runningSummary =
                    card.agentStatus === 'running' && card.agentProgress
                      ? getAgentProgressSummary(card.agentProgress, card.agentStatus, nowMs)
                      : null;

                  return (
                    <div
                      key={card.id}
                      className={`card ${cardHasConflict && !isResolvingConflict(card) ? 'card-conflict' : ''} ${card.column === 'cancelled' ? 'card-cancelled' : ''}`}
                      draggable
                      onDragStart={() => setDraggedCardId(card.id)}
                      onClick={() => setSelectedCardId(card.id)}
                    >
                      <div className="card-title">{card.title}</div>
                      {runningSummary && card.agentProgress && (
                        <div className={`card-progress card-progress-${runningSummary.health}`}>
                          <div className="card-progress-row">
                            <span className="card-progress-status">
                              <span
                                className={`progress-dot progress-dot-${runningSummary.health}`}
                              />
                              <span>{runningSummary.phaseLabel}</span>
                              {card.agentProgress.mode !== 'implement' && (
                                <span
                                  className={`card-mode-tag card-mode-${card.agentProgress.mode}`}
                                >
                                  {getAgentTaskModeLabel(card.agentProgress.mode)}
                                </span>
                              )}
                            </span>
                            <span className="card-progress-timer">
                              <Clock size={11} />
                              {runningSummary.elapsedLabel}
                            </span>
                          </div>
                          <div
                            className="card-progress-activity"
                            title={card.agentProgress.currentActivity}
                          >
                            {card.agentProgress.currentActivity}
                          </div>
                          <div className="card-progress-sub">
                            {runningSummary.activityStatusText}
                          </div>
                        </div>
                      )}
                      <div className="card-meta">
                        <span className="card-meta-left">
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <MessageSquare size={12} /> {card.comments.length}
                          </span>
                          {prNumber !== null && card.prUrl && (
                            <a
                              className={`card-pr-pill ${cardHasConflict ? 'card-pr-pill-conflict' : ''}`}
                              href={card.prUrl}
                              target="_blank"
                              rel="noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              title={`Open ${card.prUrl}`}
                            >
                              <ExternalLink size={10} /> PR #{prNumber}
                            </a>
                          )}
                          {prStatusBadge && card.column !== 'cancelled' && (
                            <span
                              className={`card-pr-status card-pr-status-${prStatusBadge.tone}`}
                              title={prStatusBadge.title}
                            >
                              {prStatusBadge.tone === 'conflict' && (
                                <AlertTriangle size={10} aria-hidden="true" />
                              )}
                              {prStatusBadge.label}
                            </span>
                          )}
                          {missingPrLink && (
                            <span
                              className="card-pr-missing"
                              title="No GitHub PR URL linked — open card to attach a PR URL for merged PR auto-sync"
                            >
                              <Link2 size={10} /> No PR link
                            </span>
                          )}
                        </span>
                        <span className="card-status-group">
                          {statusBadge && (
                            <span className={`status-pill status-${statusBadge.variant}`}>
                              {statusBadge.spinning && (
                                <RefreshCw size={10} className="spin" />
                              )}
                              {statusBadge.label}
                            </span>
                          )}
                          {cardResolveButton.visible && (
                            <button
                              type="button"
                              className={`card-resolve-btn ${cardResolveButton.active ? 'card-resolve-btn-active' : ''}`}
                              disabled={cardResolveButton.disabled}
                              title={cardResolveButton.title}
                              aria-busy={cardResolveButton.active}
                              onClick={(e) => {
                                e.stopPropagation();
                                void resolveConflictFromCard(card.id);
                              }}
                            >
                              {cardResolveButton.active ? (
                                <RefreshCw size={10} className="spin" aria-hidden="true" />
                              ) : (
                                <GitMerge size={10} aria-hidden="true" />
                              )}
                              {cardResolveButton.label}
                            </button>
                          )}
                          {card.agentStatus === 'running' && (
                            <button
                              type="button"
                              className="card-stop-btn"
                              title="Kill running agent"
                              onClick={(e) => {
                                e.stopPropagation();
                                void stopAgent(card.id);
                              }}
                            >
                              <Square size={10} fill="currentColor" />
                              Kill
                            </button>
                          )}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </main>

      {showNewCard && (
        <NewCardModal onClose={() => setShowNewCard(false)} />
      )}

      {showSettings && (
        <SettingsModal
          config={state.config}
          onClose={() => setShowSettings(false)}
        />
      )}

      {selectedCard && (
        <CardModal
          card={selectedCard}
          onCardUpdated={applyCardUpdate}
          onSyncStatusUpdated={applySyncStatus}
          onClose={() => setSelectedCardId(null)}
        />
      )}
    </div>
  );
}

function NewCardModal({ onClose }: { onClose: () => void }) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [column, setColumn] = useState<ColumnId>(DEFAULT_NEW_CARD_COLUMN);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    await fetch('/api/cards', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, description, column }),
    });
    onClose();
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={handleSubmit}>
        <div className="modal-header">
          <strong>New Card</strong>
          <button type="button" className="btn" onClick={onClose}><X size={15} /></button>
        </div>
        <div className="modal-body">
          <div className="field">
            <label>Title</label>
            <input
              className="input"
              autoFocus
              placeholder="e.g. Add dark mode toggle"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="field">
            <label>Description</label>
            <textarea
              className="textarea"
              placeholder="Details, acceptance criteria..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div className="field">
            <label>Initial Column</label>
            <select
              className="select"
              value={column}
              onChange={(e) => setColumn(e.target.value as ColumnId)}
            >
              {COLUMNS.map((c) => (
                <option key={c.id} value={c.id}>{c.title}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary">Create Card</button>
        </div>
      </form>
    </div>
  );
}

function SettingsModal({ config, onClose }: { config: RepoConfig; onClose: () => void }) {
  const [form, setForm] = useState<RepoConfig>(config);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    await fetch('/api/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(form),
    });
    onClose();
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={handleSave}>
        <div className="modal-header">
          <strong>Repository & Agent Settings</strong>
          <button type="button" className="btn" onClick={onClose}><X size={15} /></button>
        </div>
        <div className="modal-body">
          <div className="field">
            <label>Local Cloned Repo Path</label>
            <input
              className="input"
              placeholder="/Users/roy/git/my-project"
              value={form.repoPath}
              onChange={(e) => setForm({ ...form, repoPath: e.target.value })}
            />
          </div>
          <div className="field">
            <label>Repo-Based Prompt (Background Context for LLM)</label>
            <textarea
              className="textarea"
              placeholder="Describe architecture, conventions, test commands, PR guidelines..."
              value={form.repoPrompt}
              onChange={(e) => setForm({ ...form, repoPrompt: e.target.value })}
            />
          </div>
          <div className="field">
            <label>Local Agent CLI Command</label>
            <input
              className="input"
              value={form.agentCommand}
              onChange={(e) => setForm({ ...form, agentCommand: e.target.value })}
            />
          </div>
          <div className="field">
            <label>Auto-Pickup Delay (seconds for Triage → TODO / TODO / Request AI Update)</label>
            <input
              className="input"
              type="number"
              min={1}
              value={form.autoPickDelaySec}
              onChange={(e) => setForm({ ...form, autoPickDelaySec: Number(e.target.value) || 5 })}
            />
          </div>
          <div className="field">
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={Boolean(form.autoPickupPaused)}
                onChange={(e) => setForm({ ...form, autoPickupPaused: e.target.checked })}
              />
              <span>Pause automatic LLM pickup (keep TODO cards waiting until resumed)</span>
            </label>
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary">Save Settings</button>
        </div>
      </form>
    </div>
  );
}

function CardModal({
  card,
  onCardUpdated,
  onSyncStatusUpdated,
  onClose,
}: {
  card: Card;
  onCardUpdated: (updated: Card) => void;
  onSyncStatusUpdated: (next: SyncStatus | undefined) => void;
  onClose: () => void;
}) {
  const [commentText, setCommentText] = useState('');
  const [prUrlDraft, setPrUrlDraft] = useState(card.prUrl ?? '');
  const [savingPrUrl, setSavingPrUrl] = useState(false);
  const [checkingPrStatus, setCheckingPrStatus] = useState(false);
  const [prSyncFeedback, setPrSyncFeedback] = useState<CardSyncFeedback | null>(null);
  const [resolving, setResolving] = useState(false);
  const [awaitingResolvePickup, setAwaitingResolvePickup] = useState(false);
  const [resolveTriggeredInSession, setResolveTriggeredInSession] = useState(() =>
    isResolvingConflict(card),
  );
  const [startingRun, setStartingRun] = useState(false);
  const [stoppingAgent, setStoppingAgent] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const commentsRef = useRef<HTMLDivElement | null>(null);
  const stepsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setActionError(null);
    setPrSyncFeedback(null);
    setCheckingPrStatus(false);
    setResolving(false);
    setAwaitingResolvePickup(false);
    setResolveTriggeredInSession(isResolvingConflict(card));
    setStartingRun(false);
    setStoppingAgent(false);
  }, [card.id]);

  useEffect(() => {
    if (isResolvingConflict(card)) {
      setResolveTriggeredInSession(true);
    }
    if (card.agentStatus !== 'running' && card.agentStatus !== 'queued') {
      setStoppingAgent(false);
    }
  }, [card]);

  useEffect(() => {
    if (!awaitingResolvePickup) return;
    const reachedTerminalConflictState =
      card.agentProgress?.mode === 'resolve_conflict' &&
      (card.agentProgress.phase === 'completed' ||
        card.agentProgress.phase === 'stopped' ||
        card.agentProgress.phase === 'error');
    if (
      isResolvingConflict(card) ||
      card.agentStatus === 'running' ||
      card.agentStatus === 'error' ||
      reachedTerminalConflictState
    ) {
      setAwaitingResolvePickup(false);
    }
  }, [awaitingResolvePickup, card]);

  useEffect(() => {
    setPrUrlDraft(card.prUrl ?? '');
  }, [card.id, card.prUrl]);

  useEffect(() => {
    const intervalMs = card.agentStatus === 'running' ? 1000 : 60_000;
    setNow(new Date());
    const id = window.setInterval(() => setNow(new Date()), intervalMs);
    return () => window.clearInterval(id);
  }, [card.agentStatus]);

  useEffect(() => {
    if (card.agentStatus !== 'running') return;
    if (commentsRef.current) {
      commentsRef.current.scrollTop = commentsRef.current.scrollHeight;
    }
    if (stepsRef.current) {
      stepsRef.current.scrollTop = stepsRef.current.scrollHeight;
    }
  }, [card.agentStatus, card.updatedAt, card.comments.length]);

  const progressSummary = card.agentProgress
    ? getAgentProgressSummary(card.agentProgress, card.agentStatus, now.getTime())
    : null;

  const resolvingNow = isResolvingConflict(card);
  const headerStatusBadge = getCardStatusBadge(card, {
    resolvingStarting: resolving || awaitingResolvePickup,
  });
  const resolveButton = getResolveConflictButtonState({
    card,
    isRequesting: resolving,
    awaitingPickup: awaitingResolvePickup,
  });
  const resolveFeedback = getResolveConflictFeedbackState({
    card,
    isRequesting: resolving,
    awaitingPickup: awaitingResolvePickup,
    triggeredInSession: resolveTriggeredInSession,
    actionError,
    nowMs: now.getTime(),
  });

  async function updateField(patch: Partial<Card>) {
    const res = await fetch(`/api/cards/${card.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      const updated = (await res.json()) as Card;
      onCardUpdated(updated);
    }
  }

  async function savePrUrl(e: React.FormEvent) {
    e.preventDefault();
    setSavingPrUrl(true);
    setPrSyncFeedback(null);
    try {
      await updateField({ prUrl: prUrlDraft.trim() });
    } finally {
      setSavingPrUrl(false);
    }
  }

  async function checkPrStatusNow() {
    setActionError(null);
    setPrSyncFeedback(null);
    setCheckingPrStatus(true);
    try {
      const res = await fetch(`/api/cards/${card.id}/sync`, { method: 'POST' });
      const data = (await res.json().catch(() => ({}))) as CardSyncResultSummary & {
        error?: string;
        card?: Card;
        syncStatus?: SyncStatus;
      };
      if (!res.ok) {
        const message = data.error ?? `Failed to check PR status (${res.status}).`;
        setPrSyncFeedback({ tone: 'error', message });
        return;
      }
      const nextCard = data.card ?? card;
      if (data.card) {
        onCardUpdated(data.card);
      }
      if (data.syncStatus) {
        onSyncStatusUpdated(data.syncStatus);
      }
      setPrSyncFeedback(formatCardSyncFeedback(nextCard, data));
    } catch {
      setPrSyncFeedback({ tone: 'error', message: 'Failed to check PR status.' });
    } finally {
      setCheckingPrStatus(false);
    }
  }

  async function addComment(e: React.FormEvent) {
    e.preventDefault();
    if (!commentText.trim()) return;
    await fetch(`/api/cards/${card.id}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: commentText }),
    });
    setCommentText('');
  }

  async function runNow() {
    setActionError(null);
    setResolveTriggeredInSession(false);
    setStartingRun(true);
    try {
      const res = await fetch(`/api/cards/${card.id}/run`, { method: 'POST' });
      const data = (await res.json().catch(() => ({}))) as { error?: string; card?: Card };
      if (data.card) {
        onCardUpdated(data.card);
      }
      if (!res.ok) {
        setActionError(data.error ?? `Failed to start agent (${res.status}).`);
      }
    } catch {
      setActionError('Failed to start agent.');
    } finally {
      setStartingRun(false);
    }
  }

  async function stopNow() {
    setActionError(null);
    setStoppingAgent(true);
    try {
      const res = await fetch(`/api/cards/${card.id}/stop`, { method: 'POST' });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setActionError(data.error ?? `Failed to stop agent (${res.status}).`);
        setStoppingAgent(false);
      }
    } catch {
      setActionError('Failed to stop agent.');
      setStoppingAgent(false);
    }
  }

  async function resolveConflict() {
    setActionError(null);
    setResolving(true);
    setResolveTriggeredInSession(true);
    try {
      const res = await fetch(`/api/cards/${card.id}/resolve-conflict`, { method: 'POST' });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        card?: Card;
      };
      if (data.card) {
        onCardUpdated(data.card);
      }
      if (!res.ok) {
        setAwaitingResolvePickup(false);
        setResolveTriggeredInSession(false);
        setActionError(data.error ?? `Failed to start conflict resolution (${res.status}).`);
      } else if (!data.card || data.card.agentStatus !== 'running') {
        setAwaitingResolvePickup(true);
      }
    } catch {
      setAwaitingResolvePickup(false);
      setResolveTriggeredInSession(false);
      setActionError('Failed to start conflict resolution.');
    } finally {
      setResolving(false);
    }
  }

  async function deleteCard() {
    await fetch(`/api/cards/${card.id}`, { method: 'DELETE' });
    onClose();
  }

  const prUrlDirty = prUrlDraft.trim() !== (card.prUrl ?? '').trim();
  const prStatusBadge = getPrStatusBadge(card.prStatus);
  const cardHasConflict = hasPrConflict(card);
  const progressTitle =
    card.agentProgress?.mode === 'resolve_conflict'
      ? card.agentStatus === 'running'
        ? 'Resolving Merge Conflicts'
        : 'Last Conflict Resolution'
      : card.agentProgress?.mode === 'update'
        ? card.agentStatus === 'running'
          ? 'Updating Pull Request'
          : 'Last PR Update'
        : card.agentStatus === 'running'
          ? 'Live Agent Progress'
          : 'Last Agent Run';

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-header-title">
            <strong>{card.title}</strong>
            {headerStatusBadge && (
              <span className={`status-pill status-${headerStatusBadge.variant}`}>
                {headerStatusBadge.spinning && <RefreshCw size={10} className="spin" />}
                {headerStatusBadge.label}
              </span>
            )}
          </div>
          <button type="button" className="btn" onClick={onClose} aria-label="Close card modal"><X size={15} /></button>
        </div>
        <div className="modal-body">
          <div className="field">
            <label>Status Column</label>
            <div className="status-select-row">
              <select
                className="select"
                value={card.column}
                onChange={(e) => void updateField({ column: e.target.value as ColumnId })}
              >
                {COLUMNS.map((c) => (
                  <option key={c.id} value={c.id}>{c.title}</option>
                ))}
              </select>
              {!isTerminalColumn(card.column) && (
                <button
                  type="button"
                  className="btn btn-muted"
                  onClick={() => void updateField({ column: 'cancelled' })}
                  title="Mark this card as Cancelled so it will not move forward"
                >
                  <Ban size={14} />
                  Cancel Card
                </button>
              )}
            </div>
            {card.column === 'cancelled' && (
              <div className="cancelled-notice" role="status">
                <Ban size={14} />
                <span>
                  This card is <strong>Cancelled</strong> and will not move forward. Change its status
                  column above to reopen it.
                </span>
              </div>
            )}
          </div>

          <div className="field">
            <label>Pull Request URL (tracked by auto-refresh for merged → Done &amp; closed → Triage)</label>
            <form onSubmit={savePrUrl} className="pr-input-row">
              <input
                className="input"
                placeholder="https://github.com/owner/repo/pull/123"
                value={prUrlDraft}
                onChange={(e) => setPrUrlDraft(e.target.value)}
              />
              {prUrlDirty && (
                <button type="submit" className="btn btn-primary" disabled={savingPrUrl}>
                  {savingPrUrl ? 'Saving...' : 'Save'}
                </button>
              )}
              {!isTerminalColumn(card.column) && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => void checkPrStatusNow()}
                  disabled={checkingPrStatus}
                  title="Check GitHub PR status and auto-move card if merged or closed"
                >
                  <RefreshCw size={13} className={checkingPrStatus ? 'spin' : ''} />
                  {checkingPrStatus ? 'Checking...' : 'Check Status'}
                </button>
              )}
            </form>
            {(card.prUrl || (prStatusBadge && card.column !== 'cancelled')) && (
              <div className="pr-link-row">
                {card.prUrl && (
                  <a
                    className="pr-link"
                    href={card.prUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <ExternalLink size={14} />
                    {card.prUrl}
                  </a>
                )}
                {prStatusBadge && card.column !== 'cancelled' && (
                  <span
                    className={`card-pr-status card-pr-status-${prStatusBadge.tone}`}
                    title={prStatusBadge.title}
                  >
                    {prStatusBadge.tone === 'conflict' && (
                      <AlertTriangle size={10} aria-hidden="true" />
                    )}
                    {prStatusBadge.label}
                  </span>
                )}
              </div>
            )}
            {prSyncFeedback && (
              <div
                className={`pr-sync-feedback pr-sync-feedback-${prSyncFeedback.tone}`}
                role={prSyncFeedback.tone === 'error' ? 'alert' : 'status'}
              >
                {prSyncFeedback.message}
              </div>
            )}
          </div>

          {card.description && (
            <div className="field">
              <label>Description</label>
              <div className="comment">{card.description}</div>
            </div>
          )}

          {card.agentProgress && progressSummary && (
            <div className={`progress-panel progress-panel-${progressSummary.health}`}>
              <div className="progress-panel-header">
                <span className="progress-panel-title">
                  <Activity size={14} />
                  <strong>{progressTitle}</strong>
                  <span className={`progress-badge progress-badge-${progressSummary.health}`}>
                    {card.agentStatus === 'running' && (
                      <span className={`progress-dot progress-dot-${progressSummary.health}`} />
                    )}
                    {progressSummary.healthLabel}
                  </span>
                </span>
                <span className="progress-panel-tags">
                  {card.agentProgress.mode !== 'implement' && (
                    <span
                      className={`progress-tag progress-tag-mode-${card.agentProgress.mode}`}
                    >
                      {getAgentTaskModeLabel(card.agentProgress.mode)}
                    </span>
                  )}
                  <span className="progress-tag">{progressSummary.phaseLabel}</span>
                  {card.agentProgress.streamFormat === 'stream-json' && (
                    <span className="progress-tag">stream-json</span>
                  )}
                  {card.agentProgress.reattachedAt && (
                    <span
                      className="progress-tag"
                      title={`Reattached to detached agent after server reload at ${new Date(card.agentProgress.reattachedAt).toLocaleString()}`}
                    >
                      reattached
                    </span>
                  )}
                </span>
              </div>

              <div className="progress-metrics">
                <div className="progress-metric">
                  <span className="progress-metric-label">Elapsed</span>
                  <strong>{progressSummary.elapsedLabel}</strong>
                </div>
                <div className="progress-metric">
                  <span className="progress-metric-label">Activity</span>
                  <strong>{progressSummary.activityStatusText}</strong>
                </div>
                <div className="progress-metric">
                  <span className="progress-metric-label">Output</span>
                  <strong>
                    {card.agentProgress.eventCount} events ·{' '}
                    {formatBytes(card.agentProgress.outputBytes)}
                  </strong>
                </div>
                {card.agentProgress.pid !== undefined && (
                  <div className="progress-metric">
                    <span className="progress-metric-label">Process</span>
                    <strong>PID {card.agentProgress.pid}</strong>
                  </div>
                )}
              </div>

              <div className="progress-current" title={card.agentProgress.currentActivity}>
                {card.agentProgress.currentActivity}
              </div>

              {card.agentProgress.recentSteps.length > 0 && (
                <div className="progress-steps" ref={stepsRef}>
                  {card.agentProgress.recentSteps.map((step, idx) => (
                    <div key={`${idx}-${step}`} className="progress-step">
                      {step}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="field">
            <label>Comments & Agent Updates ({card.comments.length})</label>
            <div className="comments" ref={commentsRef}>
              {card.comments.map((c) => (
                <div
                  key={c.id}
                  className={`comment ${c.author === 'agent' ? 'comment-agent' : ''}`}
                >
                  <div className="comment-header">
                    <strong>{c.author === 'agent' ? '🤖 Agent' : '👤 You'}</strong>
                    <time dateTime={c.createdAt} title={new Date(c.createdAt).toLocaleString()}>
                      {formatLogTimestamp(c.createdAt, now)}
                    </time>
                  </div>
                  {c.text}
                </div>
              ))}
            </div>
          </div>

          <form onSubmit={addComment} style={{ display: 'flex', gap: 8 }}>
            <input
              className="input"
              placeholder="Leave a comment or feedback for the AI..."
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
            />
            <button type="submit" className="btn btn-primary">Send</button>
          </form>
        </div>

        {resolveFeedback && (
          <div
            className={`modal-feedback-banner modal-feedback-${resolveFeedback.tone}`}
            role={resolveFeedback.tone === 'error' ? 'alert' : 'status'}
            aria-live="polite"
          >
            <span className="modal-feedback-icon">
              {resolveFeedback.spinning ? (
                <RefreshCw size={15} className="spin" />
              ) : resolveFeedback.tone === 'success' ? (
                <CheckCircle2 size={15} />
              ) : (
                <AlertTriangle size={15} />
              )}
            </span>
            <div className="modal-feedback-copy">
              <strong className="modal-feedback-title">{resolveFeedback.title}</strong>
              <span className="modal-feedback-detail">{resolveFeedback.detail}</span>
            </div>
          </div>
        )}

        <div className="modal-footer">
          <button type="button" className="btn btn-danger" onClick={deleteCard}>
            <Trash2 size={14} /> Delete
          </button>
          <div className="modal-footer-actions">
            {(card.agentStatus === 'running' || card.agentStatus === 'queued') && (
              <button
                type="button"
                className="btn btn-danger"
                onClick={stopNow}
                disabled={stoppingAgent}
              >
                {stoppingAgent ? (
                  <RefreshCw size={13} className="spin" />
                ) : (
                  <Square size={13} fill="currentColor" />
                )}
                {stoppingAgent
                  ? 'Stopping...'
                  : card.agentStatus === 'running'
                    ? 'Kill Agent'
                    : 'Cancel Queue'}
              </button>
            )}
            {resolveButton.visible && (
              <button
                type="button"
                className={`btn btn-warning ${resolveButton.active ? 'btn-warning-active' : cardHasConflict ? 'btn-conflict' : ''}`}
                onClick={resolveConflict}
                disabled={resolveButton.disabled}
                title={resolveButton.title}
                aria-busy={resolveButton.active}
              >
                {resolveButton.active ? (
                  <RefreshCw size={14} className="spin" />
                ) : (
                  <GitMerge size={14} />
                )}
                {resolveButton.label}
              </button>
            )}
            <button
              type="button"
              className="btn btn-primary"
              onClick={runNow}
              title={
                card.column === 'cancelled'
                  ? 'Move card out of Cancelled to run the agent'
                  : undefined
              }
              disabled={
                card.column === 'cancelled' ||
                card.agentStatus === 'running' ||
                resolving ||
                awaitingResolvePickup ||
                startingRun
              }
            >
              {startingRun || (card.agentStatus === 'running' && !resolvingNow) ? (
                <>
                  <RefreshCw size={14} className="spin" />
                  {startingRun ? 'Starting...' : 'Running...'}
                </>
              ) : (
                <>
                  <Play size={14} /> Run Agent Now
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
