import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  AUTO_REFRESH_INTERVAL_MS,
  type Card,
  type SyncError,
  type SyncStatus,
} from '../src/types.js';
import { parseGithubPrUrl, resolveCardPrUrl, type ParsedGithubPr } from '../src/pr.js';
import { store as defaultStore } from './store.js';

const execFileAsync = promisify(execFile);

export { parseGithubPrUrl, type ParsedGithubPr };

export interface SyncResult {
  checkedRepos: number;
  trackedPrCards: number;
  untrackedPrReviewCards: number;
  mergedCardIds: string[];
  updatedPrUrlCardIds: string[];
  errors: SyncError[];
}

export interface SyncOptions {
  store?: typeof defaultStore;
  fetchMerged?: (ownerRepo: string) => Promise<Set<number>>;
  onBeforeMarkDone?: (cardId: string, pr: ParsedGithubPr) => void;
}

export type SyncStatusListener = (status: SyncStatus) => void;
export function extractPrUrl(card: Card): string | undefined {
  return resolveCardPrUrl(card);
}

export function countPrTracking(cards: Card[]): {
  trackedPrCards: number;
  untrackedPrReviewCards: number;
} {
  let trackedPrCards = 0;
  let untrackedPrReviewCards = 0;

  for (const card of cards) {
    if (card.column === 'done') continue;
    const url = extractPrUrl(card);
    if (url && parseGithubPrUrl(url)) {
      trackedPrCards += 1;
    } else if (card.column === 'pr_review') {
      untrackedPrReviewCards += 1;
    }
  }

  return { trackedPrCards, untrackedPrReviewCards };
}

export async function fetchMergedPrNumbers(ownerRepo: string): Promise<Set<number>> {
  const { stdout } = await execFileAsync(
    'gh',
    ['pr', 'list', '--repo', ownerRepo, '--state', 'merged', '--limit', '100', '--json', 'number'],
    { timeout: 10000 },
  );
  const items = JSON.parse(stdout) as Array<{ number?: unknown }>;
  const numbers = new Set<number>();
  if (Array.isArray(items)) {
    for (const item of items) {
      if (typeof item?.number === 'number' && Number.isInteger(item.number)) {
        numbers.add(item.number);
      }
    }
  }
  return numbers;
}

let syncInFlight: Promise<SyncResult> | null = null;

async function runSyncMergedPrs(options?: SyncOptions): Promise<SyncResult> {
  const targetStore = options?.store ?? defaultStore;
  const fetchMerged = options?.fetchMerged ?? fetchMergedPrNumbers;
  const result: SyncResult = {
    checkedRepos: 0,
    trackedPrCards: 0,
    untrackedPrReviewCards: 0,
    mergedCardIds: [],
    updatedPrUrlCardIds: [],
    errors: [],
  };

  const byRepo = new Map<string, Array<{ cardId: string; pr: ParsedGithubPr }>>();

  for (const card of targetStore.getState().cards) {
    const url = extractPrUrl(card);
    if (!url) continue;

    if (card.prUrl !== url) {
      targetStore.updateCard(card.id, { prUrl: url });
      result.updatedPrUrlCardIds.push(card.id);
    }

    if (card.column === 'done') continue;

    const pr = parseGithubPrUrl(url);
    if (!pr) continue;

    const ownerRepo = `${pr.owner}/${pr.repo}`;
    const list = byRepo.get(ownerRepo) ?? [];
    list.push({ cardId: card.id, pr });
    byRepo.set(ownerRepo, list);
  }

  for (const [ownerRepo, entries] of byRepo) {
    result.checkedRepos += 1;
    let mergedNumbers: Set<number>;
    try {
      mergedNumbers = await fetchMerged(ownerRepo);
    } catch (err) {
      result.errors.push({
        repo: ownerRepo,
        message: err instanceof Error ? err.message : String(err),
      });
      continue;
    }

    for (const { cardId, pr } of entries) {
      if (!mergedNumbers.has(pr.number)) continue;
      const latest = targetStore.getCard(cardId);
      if (!latest || latest.column === 'done') continue;

      options?.onBeforeMarkDone?.(cardId, pr);
      targetStore.updateCard(cardId, {
        column: 'done',
        agentStatus: 'idle',
        prUrl: pr.canonicalUrl,
      });
      targetStore.addComment(
        cardId,
        'agent',
        `✅ PR #${pr.number} is merged (${pr.canonicalUrl}). Auto-moved to **Done**.`,
      );
      result.mergedCardIds.push(cardId);
    }
  }

  const afterCounts = countPrTracking(targetStore.getState().cards);
  result.trackedPrCards = afterCounts.trackedPrCards;
  result.untrackedPrReviewCards = afterCounts.untrackedPrReviewCards;

  return result;
}

export function syncMergedPrs(options?: SyncOptions): Promise<SyncResult> {
  if (syncInFlight) return syncInFlight;
  const run = runSyncMergedPrs(options).finally(() => {
    if (syncInFlight === run) {
      syncInFlight = null;
    }
  });
  syncInFlight = run;
  return run;
}

export class SyncStateTracker {
  private status: SyncStatus;
  private listeners = new Set<SyncStatusListener>();
  private inFlightPromise: Promise<SyncResult> | null = null;
  private now: () => number;

  constructor(options?: { enabled?: boolean; intervalMs?: number; now?: () => number }) {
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
      errors: [],
    };
  }

  subscribe(listener: SyncStatusListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(targetStore?: typeof defaultStore): void {
    const snapshot = this.getStatus(targetStore);
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }

  configure(
    config: { enabled: boolean; intervalMs: number; nextSyncAt?: string | null },
    targetStore?: typeof defaultStore,
  ): SyncStatus {
    this.status.enabled = config.enabled;
    this.status.intervalMs = config.enabled ? config.intervalMs : 0;
    this.status.nextSyncAt = config.enabled ? (config.nextSyncAt ?? null) : null;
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
    const counts = targetStore ? countPrTracking(targetStore.getState().cards) : null;
    return {
      ...this.status,
      trackedPrCards: counts ? counts.trackedPrCards : this.status.trackedPrCards,
      untrackedPrReviewCards: counts
        ? counts.untrackedPrReviewCards
        : this.status.untrackedPrReviewCards,
      lastMergedCardIds: [...this.status.lastMergedCardIds],
      errors: this.status.errors.map((e) => ({ ...e })),
    };
  }

  runSync(options?: SyncOptions): Promise<SyncResult> {
    if (this.inFlightPromise) {
      return this.inFlightPromise;
    }

    const targetStore = options?.store ?? defaultStore;
    const startedIso = new Date(this.now()).toISOString();
    this.status.inFlight = true;
    this.status.status = 'syncing';
    this.status.lastStartedAt = startedIso;
    this.status.nextSyncAt = null;
    this.emit(targetStore);

    const run = (async (): Promise<SyncResult> => {
      try {
        const result = await runSyncMergedPrs(options);
        const completedMs = this.now();
        this.status.inFlight = false;
        this.status.lastCompletedAt = new Date(completedMs).toISOString();
        this.status.checkedRepos = result.checkedRepos;
        this.status.trackedPrCards = result.trackedPrCards;
        this.status.untrackedPrReviewCards = result.untrackedPrReviewCards;
        this.status.lastMergedCount = result.mergedCardIds.length;
        this.status.lastMergedCardIds = [...result.mergedCardIds];
        this.status.errors = result.errors.map((e) => ({ ...e }));
        this.status.status = result.errors.length > 0 ? 'error' : 'ok';
        this.status.nextSyncAt =
          this.status.enabled && this.status.intervalMs > 0
            ? new Date(completedMs + this.status.intervalMs).toISOString()
            : null;
        this.emit(targetStore);
        return result;
      } catch (err) {
        const completedMs = this.now();
        const message = err instanceof Error ? err.message : String(err);
        const counts = countPrTracking(targetStore.getState().cards);
        const fallback: SyncResult = {
          checkedRepos: 0,
          trackedPrCards: counts.trackedPrCards,
          untrackedPrReviewCards: counts.untrackedPrReviewCards,
          mergedCardIds: [],
          updatedPrUrlCardIds: [],
          errors: [{ repo: 'sync', message }],
        };
        this.status.inFlight = false;
        this.status.lastCompletedAt = new Date(completedMs).toISOString();
        this.status.checkedRepos = 0;
        this.status.trackedPrCards = counts.trackedPrCards;
        this.status.untrackedPrReviewCards = counts.untrackedPrReviewCards;
        this.status.lastMergedCount = 0;
        this.status.lastMergedCardIds = [];
        this.status.errors = fallback.errors;
        this.status.status = 'error';
        this.status.nextSyncAt =
          this.status.enabled && this.status.intervalMs > 0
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

    this.inFlightPromise = run;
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

export function createSyncScheduler(options: SyncSchedulerOptions): { stop: () => void } {
  const tracker = options.tracker ?? syncTracker;
  const targetStore = options.syncOptions?.store ?? defaultStore;
  const { intervalMs } = options;

  if (!Number.isFinite(intervalMs) || intervalMs <= 0) {
    tracker.configure({ enabled: false, intervalMs: 0, nextSyncAt: null }, targetStore);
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
      tracker.configure({ enabled: false, intervalMs: 0, nextSyncAt: null }, targetStore);
    },
  };
}
