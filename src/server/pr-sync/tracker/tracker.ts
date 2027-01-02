import {
  AUTO_REFRESH_INTERVAL_MS,
  type SyncStatus,
} from '../../../shared/types.js';
import { store as defaultStore } from '../../store.js';
import { runSyncMergedPrs } from '../engine.js';
import { countPrTracking } from '../parsers/parsers.js';
import type { SyncOptions, SyncResult, SyncStatusListener } from '../types.js';

export class SyncStateTracker {
  private status: SyncStatus;
  private listeners = new Set<SyncStatusListener>();
  private inFlightPromise: Promise<SyncResult> | null = null;
  private activeRuns = 0;
  private now: () => number;

  constructor(options?: {
    enabled?: boolean;
    intervalMs?: number;
    now?: () => number;
  }) {
    const enabled = options?.enabled ?? false;
    const intervalMs = options?.intervalMs ?? AUTO_REFRESH_INTERVAL_MS;
    this.now = options?.now ?? (() => Date.now());
    this.status = {
      enabled,
      intervalMs: enabled ? intervalMs : 0,
      status: enabled ? 'idle' : 'disabled',
      inFlight: false,
      lastStartedAt: null,
      lastCompletedAt: null,
      nextSyncAt: null,
      checkedRepos: 0,
      trackedPrCards: 0,
      untrackedPrReviewCards: 0,
      lastMergedCount: 0,
      lastMergedCardIds: [],
      lastClosedCount: 0,
      lastClosedCardIds: [],
      lastDiscoveredCount: 0,
      lastStatusUpdatedCount: 0,
      errors: [],
    };
  }

  subscribe(listener: SyncStatusListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(targetStore?: typeof defaultStore): void {
    const snapshot = this.getStatus(targetStore);
    this.listeners.forEach((listener) => {
      listener(snapshot);
    });
  }

  configure(
    config: {
      enabled: boolean;
      intervalMs: number;
      nextSyncAt?: string | null;
    },
    targetStore?: typeof defaultStore,
  ): SyncStatus {
    this.status.enabled = config.enabled;
    this.status.intervalMs = config.enabled ? config.intervalMs : 0;
    this.status.nextSyncAt = config.enabled
      ? (config.nextSyncAt ?? null)
      : null;
    if (!this.status.inFlight) {
      if (!config.enabled && this.status.lastCompletedAt === null) {
        this.status.status = 'disabled';
      } else if (config.enabled && this.status.status === 'disabled') {
        this.status.status = 'idle';
      }
    }
    this.emit(targetStore);
    return this.getStatus(targetStore);
  }

  getStatus(targetStore?: typeof defaultStore): SyncStatus {
    const counts = targetStore
      ? countPrTracking(targetStore.getState().cards)
      : null;
    return {
      ...this.status,
      trackedPrCards: counts
        ? counts.trackedPrCards
        : this.status.trackedPrCards,
      untrackedPrReviewCards: counts
        ? counts.untrackedPrReviewCards
        : this.status.untrackedPrReviewCards,
      lastMergedCardIds: [...this.status.lastMergedCardIds],
      lastClosedCardIds: [...(this.status.lastClosedCardIds ?? [])],
      errors: this.status.errors.map((e) => ({ ...e })),
    };
  }

  runSync(options?: SyncOptions): Promise<SyncResult> {
    if (!options?.cardId && this.inFlightPromise) {
      return this.inFlightPromise;
    }

    const targetStore = options?.store ?? defaultStore;
    const startedIso = new Date(this.now()).toISOString();
    this.activeRuns += 1;
    this.status.inFlight = true;
    this.status.status = 'syncing';
    this.status.lastStartedAt = startedIso;
    this.status.nextSyncAt = null;
    this.emit(targetStore);

    const run = (async (): Promise<SyncResult> => {
      try {
        const result = await runSyncMergedPrs({
          ...options,
          now: options?.now ?? this.now,
        });
        const completedMs = this.now();
        this.activeRuns = Math.max(0, this.activeRuns - 1);
        this.status.inFlight = this.activeRuns > 0;
        this.status.lastCompletedAt = new Date(completedMs).toISOString();
        this.status.checkedRepos = result.checkedRepos;
        this.status.trackedPrCards = result.trackedPrCards;
        this.status.untrackedPrReviewCards = result.untrackedPrReviewCards;
        this.status.lastMergedCount = result.mergedCardIds.length;
        this.status.lastMergedCardIds = [...result.mergedCardIds];
        this.status.lastClosedCount = result.closedCardIds.length;
        this.status.lastClosedCardIds = [...result.closedCardIds];
        this.status.lastDiscoveredCount = result.updatedPrUrlCardIds.length;
        this.status.lastStatusUpdatedCount = result.statusUpdatedCardIds.length;
        this.status.errors = result.errors.map((e) => ({ ...e }));
        this.status.status = this.status.inFlight
          ? 'syncing'
          : result.errors.length > 0
            ? 'error'
            : 'ok';
        this.status.nextSyncAt =
          !this.status.inFlight &&
          this.status.enabled &&
          this.status.intervalMs > 0
            ? new Date(completedMs + this.status.intervalMs).toISOString()
            : null;
        this.emit(targetStore);
        return result;
      } catch (err) {
        const completedMs = this.now();
        this.activeRuns = Math.max(0, this.activeRuns - 1);
        const message = err instanceof Error ? err.message : String(err);
        const counts = countPrTracking(targetStore.getState().cards);
        const fallback: SyncResult = {
          checkedRepos: 0,
          trackedPrCards: counts.trackedPrCards,
          untrackedPrReviewCards: counts.untrackedPrReviewCards,
          mergedCardIds: [],
          closedCardIds: [],
          updatedPrUrlCardIds: [],
          statusUpdatedCardIds: [],
          errors: [{ repo: 'sync', message }],
        };
        this.status.inFlight = this.activeRuns > 0;
        this.status.lastCompletedAt = new Date(completedMs).toISOString();
        this.status.checkedRepos = 0;
        this.status.trackedPrCards = counts.trackedPrCards;
        this.status.untrackedPrReviewCards = counts.untrackedPrReviewCards;
        this.status.lastMergedCount = 0;
        this.status.lastMergedCardIds = [];
        this.status.lastClosedCount = 0;
        this.status.lastClosedCardIds = [];
        this.status.lastDiscoveredCount = 0;
        this.status.lastStatusUpdatedCount = 0;
        this.status.errors = fallback.errors;
        this.status.status = this.status.inFlight ? 'syncing' : 'error';
        this.status.nextSyncAt =
          !this.status.inFlight &&
          this.status.enabled &&
          this.status.intervalMs > 0
            ? new Date(completedMs + this.status.intervalMs).toISOString()
            : null;
        this.emit(targetStore);
        return fallback;
      }
    })().finally(() => {
      if (this.inFlightPromise === run) {
        this.inFlightPromise = null;
      }
    });

    if (!options?.cardId) {
      this.inFlightPromise = run;
    }
    return run;
  }
}

export const syncTracker = new SyncStateTracker();

export interface SyncSchedulerOptions {
  intervalMs: number;
  tracker?: SyncStateTracker;
  syncOptions?: SyncOptions;
  initialDelayMs?: number;
}

export const createSyncScheduler = (
  options: SyncSchedulerOptions,
): {
  stop: () => void;
} => {
  const tracker = options.tracker ?? syncTracker;
  const targetStore = options.syncOptions?.store ?? defaultStore;
  const { intervalMs } = options;

  if (!Number.isFinite(intervalMs) || intervalMs <= 0) {
    tracker.configure(
      { enabled: false, intervalMs: 0, nextSyncAt: null },
      targetStore,
    );
    return { stop: () => {} };
  }

  const initialDelayMs = Math.max(0, options.initialDelayMs ?? 0);
  tracker.configure(
    {
      enabled: true,
      intervalMs,
      nextSyncAt: new Date(Date.now() + initialDelayMs).toISOString(),
    },
    targetStore,
  );

  let stopped = false;
  const trigger = () => {
    if (stopped) return;
    void tracker.runSync(options.syncOptions);
  };

  const initialTimer = setTimeout(trigger, initialDelayMs);
  initialTimer.unref();

  const recurringTimer = setInterval(trigger, intervalMs);
  recurringTimer.unref();

  return {
    stop() {
      if (stopped) return;
      stopped = true;
      clearTimeout(initialTimer);
      clearInterval(recurringTimer);
      tracker.configure(
        { enabled: false, intervalMs: 0, nextSyncAt: null },
        targetStore,
      );
    },
  };
};
