import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { promisify } from 'node:util';
import {
  AUTO_REFRESH_INTERVAL_MS,
  isTerminalColumn,
  type Card,
  type CardPrStatus,
  type PrLifecycleState,
  type PrMergeability,
  type PrReviewDecision,
  type SyncError,
  type SyncStatus,
} from '../shared/types.js';
import { store as defaultStore } from './store.js';

const execFileAsync = promisify(execFile);

const GITHUB_PR_URL_RE = /https?:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/pull\/(\d+)/i;
const EXPLICIT_PR_URL_RE = /PR_URL:\s*(https?:\/\/github\.com\/[^\s)\]>'"]+)/gi;
const SHORTHAND_PR_NUMBER_RE = /\b(?:PR\s*#?|pull\/)(\d+)\b/gi;
const BRANCH_MENTION_RE =
  /(?:branch\s+`?([A-Za-z0-9._/-]+)`?|`((?:feat|fix|chore|docs|refactor|test|ci|build|perf|style)\/[A-Za-z0-9._/-]+)`)/gi;
const GITHUB_HTTPS_REMOTE_RE = /^https?:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/i;
const GITHUB_SSH_REMOTE_RE = /^(?:ssh:\/\/)?git@github\.com[:/]([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/i;

const PR_JSON_FIELDS =
  'number,state,isDraft,url,headRefName,mergeable,mergeStateStatus,reviewDecision,mergedAt';

export interface ParsedGithubPr {
  owner: string;
  repo: string;
  number: number;
  canonicalUrl: string;
}

export interface RemotePrInfo {
  number: number;
  state: PrLifecycleState;
  url?: string;
  headRefName?: string;
  mergeable?: PrMergeability;
  reviewDecision?: PrReviewDecision;
}

export interface SyncResult {
  checkedRepos: number;
  trackedPrCards: number;
  untrackedPrReviewCards: number;
  mergedCardIds: string[];
  closedCardIds: string[];
  updatedPrUrlCardIds: string[];
  statusUpdatedCardIds: string[];
  errors: SyncError[];
}

export interface SyncOptions {
  store?: typeof defaultStore;
  cardId?: string;
  fetchMerged?: (ownerRepo: string) => Promise<Set<number>>;
  fetchPrStates?: (
    ownerRepo: string,
    trackedNumbers?: number[],
  ) => Promise<Map<number, RemotePrInfo>>;
  detectDefaultRepo?: (repoPath: string) => Promise<string | null>;
  fetchLocalMerged?: (repoPath: string) => Promise<Set<number>>;
  onBeforeMarkDone?: (cardId: string, pr: ParsedGithubPr) => void;
  now?: () => number;
}

export type SyncStatusListener = (status: SyncStatus) => void;

export function parseGithubPrUrl(rawUrl: string): ParsedGithubPr | null {
  const match = rawUrl.match(GITHUB_PR_URL_RE);
  if (!match) return null;
  const [, owner, repo, numStr] = match;
  const number = Number(numStr);
  if (!Number.isInteger(number) || number <= 0) return null;
  return {
    owner,
    repo,
    number,
    canonicalUrl: `https://github.com/${owner}/${repo}/pull/${number}`,
  };
}

export function extractExplicitPrUrl(text: string): string | undefined {
  const matches = Array.from(text.matchAll(EXPLICIT_PR_URL_RE));
  for (let i = matches.length - 1; i >= 0; i--) {
    const parsed = parseGithubPrUrl(matches[i][1]);
    if (parsed) return parsed.canonicalUrl;
  }
  return undefined;
}

export function extractAnyGithubPrUrl(text: string): string | undefined {
  const explicit = extractExplicitPrUrl(text);
  if (explicit) return explicit;
  const parsed = parseGithubPrUrl(text);
  return parsed?.canonicalUrl;
}

export function parseGithubRemoteUrl(remoteUrl: string): string | null {
  const trimmed = remoteUrl.trim();
  if (!trimmed) return null;
  const httpsMatch = trimmed.match(GITHUB_HTTPS_REMOTE_RE);
  if (httpsMatch) return `${httpsMatch[1]}/${httpsMatch[2]}`;
  const sshMatch = trimmed.match(GITHUB_SSH_REMOTE_RE);
  if (sshMatch) return `${sshMatch[1]}/${sshMatch[2]}`;
  return null;
}

export async function detectLocalGithubRepo(repoPath: string): Promise<string | null> {
  const trimmed = repoPath.trim();
  if (!trimmed || !fs.existsSync(trimmed)) return null;
  try {
    const { stdout } = await execFileAsync('git', ['-C', trimmed, 'remote', 'get-url', 'origin'], {
      timeout: 3000,
    });
    return parseGithubRemoteUrl(stdout);
  } catch {
    return null;
  }
}

export function extractMergedPrNumbersFromGitLog(logOutput: string): Set<number> {
  const merged = new Set<number>();
  for (const line of logOutput.split(/\r?\n/)) {
    const squashMatch = line.match(/\(#(\d+)\)\s*$/);
    if (squashMatch) {
      const num = Number(squashMatch[1]);
      if (Number.isInteger(num) && num > 0) merged.add(num);
    }
    const mergeMatch = line.match(/Merge pull request #(\d+)\b/i);
    if (mergeMatch) {
      const num = Number(mergeMatch[1]);
      if (Number.isInteger(num) && num > 0) merged.add(num);
    }
  }
  return merged;
}

export async function fetchLocalMergedPrNumbers(repoPath: string): Promise<Set<number>> {
  const trimmed = repoPath.trim();
  if (!trimmed || !fs.existsSync(trimmed)) return new Set();

  const candidateRefs = ['origin/main', 'main', 'origin/master', 'master', 'HEAD'];
  for (const ref of candidateRefs) {
    try {
      const { stdout } = await execFileAsync(
        'git',
        ['-C', trimmed, 'log', ref, '-n', '300', '--format=%s%n%b'],
        { timeout: 4000 },
      );
      return extractMergedPrNumbersFromGitLog(stdout);
    } catch {
      // Try next candidate ref.
    }
  }
  return new Set();
}

export function extractBranchNames(card: Pick<Card, 'comments'>): string[] {
  const seen = new Set<string>();
  const branches: string[] = [];

  for (let i = card.comments.length - 1; i >= 0; i--) {
    if (card.comments[i].author !== 'agent') continue;
    const matches = Array.from(card.comments[i].text.matchAll(BRANCH_MENTION_RE));
    for (let j = matches.length - 1; j >= 0; j--) {
      const raw = (matches[j][1] ?? matches[j][2] ?? '').trim().replace(/[.,:;!?]+$/, '');
      if (
        !raw ||
        raw.length < 3 ||
        raw === 'main' ||
        raw === 'master' ||
        raw === 'origin/main' ||
        raw === 'origin/master' ||
        !raw.includes('/')
      ) {
        continue;
      }
      if (!seen.has(raw)) {
        seen.add(raw);
        branches.push(raw);
      }
    }
  }

  return branches;
}

export function extractPrUrl(card: Card, defaultRepo?: string | null): string | undefined {
  if (card.prUrl) {
    const parsed = parseGithubPrUrl(card.prUrl);
    if (parsed) return parsed.canonicalUrl;
  }

  for (let i = card.comments.length - 1; i >= 0; i--) {
    const explicit = extractExplicitPrUrl(card.comments[i].text);
    if (explicit) return explicit;
  }

  for (let i = card.comments.length - 1; i >= 0; i--) {
    if (card.comments[i].author !== 'agent') continue;
    const parsed = parseGithubPrUrl(card.comments[i].text);
    if (parsed) return parsed.canonicalUrl;
  }

  if (defaultRepo && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(defaultRepo)) {
    for (let i = card.comments.length - 1; i >= 0; i--) {
      if (card.comments[i].author !== 'agent') continue;
      const matches = Array.from(card.comments[i].text.matchAll(SHORTHAND_PR_NUMBER_RE));
      for (let j = matches.length - 1; j >= 0; j--) {
        const num = Number(matches[j][1]);
        if (Number.isInteger(num) && num > 0) {
          return `https://github.com/${defaultRepo}/pull/${num}`;
        }
      }
    }
  }

  return undefined;
}

export function countPrTracking(
  cards: Card[],
  defaultRepo?: string | null,
): {
  trackedPrCards: number;
  untrackedPrReviewCards: number;
} {
  let trackedPrCards = 0;
  let untrackedPrReviewCards = 0;

  for (const card of cards) {
    if (isTerminalColumn(card.column)) continue;
    const url = extractPrUrl(card, defaultRepo);
    if (url) {
      trackedPrCards += 1;
    } else if (card.column === 'pr_review') {
      untrackedPrReviewCards += 1;
    }
  }

  return { trackedPrCards, untrackedPrReviewCards };
}

function normalizePrState(raw: Record<string, unknown>): PrLifecycleState {
  const state = typeof raw.state === 'string' ? raw.state.toUpperCase() : '';
  if (state === 'MERGED' || (typeof raw.mergedAt === 'string' && raw.mergedAt.trim().length > 0)) {
    return 'merged';
  }
  if (state === 'CLOSED') {
    return 'closed';
  }
  if (Boolean(raw.isDraft)) {
    return 'draft';
  }
  return 'open';
}

function normalizeMergeable(
  raw: unknown,
  rawMergeStateStatus?: unknown,
): PrMergeability | undefined {
  const mergeState =
    typeof rawMergeStateStatus === 'string' ? rawMergeStateStatus.toUpperCase() : '';
  if (mergeState === 'DIRTY') return 'conflicting';

  if (typeof raw !== 'string') return undefined;
  const upper = raw.toUpperCase();
  if (upper === 'MERGEABLE') return 'mergeable';
  if (upper === 'CONFLICTING') return 'conflicting';
  if (upper === 'UNKNOWN') return 'unknown';
  return undefined;
}

function normalizeReviewDecision(raw: unknown): PrReviewDecision | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  const upper = raw.toUpperCase();
  if (upper === 'APPROVED') return 'approved';
  if (upper === 'CHANGES_REQUESTED') return 'changes_requested';
  if (upper === 'REVIEW_REQUIRED') return 'review_required';
  return 'none';
}

export function parseRemotePrItem(item: unknown): RemotePrInfo | null {
  if (!item || typeof item !== 'object') return null;
  const rec = item as Record<string, unknown>;
  if (typeof rec.number !== 'number' || !Number.isInteger(rec.number) || rec.number <= 0) {
    return null;
  }
  return {
    number: rec.number,
    state: normalizePrState(rec),
    url: typeof rec.url === 'string' ? rec.url : undefined,
    headRefName: typeof rec.headRefName === 'string' ? rec.headRefName : undefined,
    mergeable: normalizeMergeable(rec.mergeable, rec.mergeStateStatus),
    reviewDecision: normalizeReviewDecision(rec.reviewDecision),
  };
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

export async function fetchRepoPrStates(
  ownerRepo: string,
  trackedNumbers: number[] = [],
): Promise<Map<number, RemotePrInfo>> {
  const { stdout } = await execFileAsync(
    'gh',
    ['pr', 'list', '--repo', ownerRepo, '--state', 'all', '--limit', '100', '--json', PR_JSON_FIELDS],
    { timeout: 10000 },
  );
  const items = JSON.parse(stdout) as unknown;
  const map = new Map<number, RemotePrInfo>();
  if (Array.isArray(items)) {
    for (const item of items) {
      const parsed = parseRemotePrItem(item);
      if (parsed) {
        map.set(parsed.number, parsed);
      }
    }
  }

  // Fetch tracked PRs directly via `gh pr view` when absent from the latest 100 list
  // or when GitHub returned unknown mergeability for an active (open/draft) PR.
  const numbersToInspect = Array.from(new Set(trackedNumbers)).filter((num) => {
    const existing = map.get(num);
    if (!existing) return true;
    return (
      (existing.state === 'open' || existing.state === 'draft') &&
      (!existing.mergeable || existing.mergeable === 'unknown')
    );
  });
  for (const num of numbersToInspect) {
    try {
      const { stdout: viewStdout } = await execFileAsync(
        'gh',
        ['pr', 'view', String(num), '--repo', ownerRepo, '--json', PR_JSON_FIELDS],
        { timeout: 10000 },
      );
      const parsed = parseRemotePrItem(JSON.parse(viewStdout));
      if (parsed) {
        map.set(parsed.number, parsed);
      }
    } catch {
      // Ignore individual lookup errors for non-existent/inaccessible PR numbers.
    }
  }

  return map;
}

function hasPrStatusChanged(prev: CardPrStatus | undefined, next: CardPrStatus): boolean {
  if (!prev) return true;
  return (
    prev.number !== next.number ||
    prev.state !== next.state ||
    prev.mergeable !== next.mergeable ||
    prev.reviewDecision !== next.reviewDecision ||
    prev.headRefName !== next.headRefName
  );
}

let syncInFlight: Promise<SyncResult> | null = null;

async function runSyncMergedPrs(options?: SyncOptions): Promise<SyncResult> {
  const targetStore = options?.store ?? defaultStore;
  const nowFn = options?.now ?? (() => Date.now());
  const repoPath = targetStore.getState().config.repoPath?.trim() ?? '';
  const detectRepo = options?.detectDefaultRepo ?? detectLocalGithubRepo;
  const defaultRepo = repoPath ? await detectRepo(repoPath) : null;

  const customFetcherProvided = Boolean(options?.fetchPrStates || options?.fetchMerged);
  const fetchPrStates =
    options?.fetchPrStates ??
    (options?.fetchMerged
      ? async (ownerRepo: string): Promise<Map<number, RemotePrInfo>> => {
          const merged = await options.fetchMerged!(ownerRepo);
          const map = new Map<number, RemotePrInfo>();
          for (const num of merged) {
            map.set(num, { number: num, state: 'merged' });
          }
          return map;
        }
      : fetchRepoPrStates);

  const result: SyncResult = {
    checkedRepos: 0,
    trackedPrCards: 0,
    untrackedPrReviewCards: 0,
    mergedCardIds: [],
    closedCardIds: [],
    updatedPrUrlCardIds: [],
    statusUpdatedCardIds: [],
    errors: [],
  };

  const allCards = targetStore.getState().cards;
  const candidateCards = options?.cardId
    ? allCards.filter((c) => c.id === options.cardId)
    : allCards;

  const byRepo = new Map<string, Array<{ cardId: string; pr: ParsedGithubPr }>>();
  const untrackedWithBranches: Array<{ cardId: string; branches: string[] }> = [];

  for (const card of candidateCards) {
    if (isTerminalColumn(card.column)) continue;
    const url = extractPrUrl(card, defaultRepo);
    if (!url) {
      if (card.column === 'pr_review' || card.column === 'request_ai_update') {
        const branches = extractBranchNames(card);
        if (branches.length > 0 && defaultRepo) {
          untrackedWithBranches.push({ cardId: card.id, branches });
        }
      }
      continue;
    }
    const pr = parseGithubPrUrl(url);
    if (!pr) continue;

    if (card.prUrl !== pr.canonicalUrl) {
      targetStore.updateCard(card.id, { prUrl: pr.canonicalUrl });
      result.updatedPrUrlCardIds.push(card.id);
    }

    const ownerRepo = `${pr.owner}/${pr.repo}`;
    const list = byRepo.get(ownerRepo) ?? [];
    list.push({ cardId: card.id, pr });
    byRepo.set(ownerRepo, list);
  }

  // Ensure defaultRepo is queried if we have untracked cards with branch mentions.
  if (defaultRepo && untrackedWithBranches.length > 0 && !byRepo.has(defaultRepo)) {
    byRepo.set(defaultRepo, []);
  }

  for (const [ownerRepo, entries] of byRepo) {
    result.checkedRepos += 1;
    let prStates: Map<number, RemotePrInfo>;
    const trackedNumbers = entries.map((e) => e.pr.number);

    try {
      prStates = await fetchPrStates(ownerRepo, trackedNumbers);
    } catch (err) {
      result.errors.push({
        repo: ownerRepo,
        message: err instanceof Error ? err.message : String(err),
      });

      // Local git fallback when default gh lookup fails and this repo matches local repoPath.
      const allowLocalFallback =
        Boolean(options?.fetchLocalMerged) ||
        (!customFetcherProvided && Boolean(repoPath) && defaultRepo === ownerRepo);
      if (!allowLocalFallback) {
        continue;
      }

      const fetchLocal = options?.fetchLocalMerged ?? fetchLocalMergedPrNumbers;
      let localMerged: Set<number>;
      try {
        localMerged = await fetchLocal(repoPath);
      } catch {
        continue;
      }
      if (localMerged.size === 0) continue;

      prStates = new Map<number, RemotePrInfo>();
      for (const num of localMerged) {
        prStates.set(num, { number: num, state: 'merged' });
      }
    }

    // Attempt exact branch-name PR discovery for untracked PR Review / Request AI Update cards.
    if (defaultRepo === ownerRepo && untrackedWithBranches.length > 0) {
      const byHeadRef = new Map<string, RemotePrInfo[]>();
      for (const info of prStates.values()) {
        if (!info.headRefName) continue;
        const list = byHeadRef.get(info.headRefName) ?? [];
        list.push(info);
        byHeadRef.set(info.headRefName, list);
      }

      for (const { cardId, branches } of untrackedWithBranches) {
        let matchedPr: RemotePrInfo | undefined;
        for (const branch of branches) {
          const candidates = byHeadRef.get(branch);
          if (candidates && candidates.length === 1) {
            matchedPr = candidates[0];
            break;
          }
        }
        if (!matchedPr) continue;

        const [owner, repo] = ownerRepo.split('/');
        const canonicalUrl = `https://github.com/${owner}/${repo}/pull/${matchedPr.number}`;
        const latest = targetStore.getCard(cardId);
        if (!latest || isTerminalColumn(latest.column)) continue;

        targetStore.updateCard(cardId, { prUrl: canonicalUrl });
        result.updatedPrUrlCardIds.push(cardId);
        entries.push({
          cardId,
          pr: {
            owner,
            repo,
            number: matchedPr.number,
            canonicalUrl,
          },
        });
      }
    }

    const checkedAt = new Date(nowFn()).toISOString();

    for (const { cardId, pr } of entries) {
      const info = prStates.get(pr.number);
      if (!info) continue;

      const latest = targetStore.getCard(cardId);
      if (!latest || isTerminalColumn(latest.column)) continue;

      const nextPrStatus: CardPrStatus = {
        number: pr.number,
        state: info.state,
        ...(info.mergeable ? { mergeable: info.mergeable } : {}),
        ...(info.reviewDecision ? { reviewDecision: info.reviewDecision } : {}),
        ...(info.headRefName ? { headRefName: info.headRefName } : {}),
        checkedAt,
      };

      if (info.state === 'merged') {
        options?.onBeforeMarkDone?.(cardId, pr);
        targetStore.updateCard(cardId, {
          column: 'done',
          agentStatus: 'idle',
          prUrl: pr.canonicalUrl,
          prStatus: nextPrStatus,
        });
        targetStore.addComment(
          cardId,
          'agent',
          `✅ PR #${pr.number} is merged (${pr.canonicalUrl}). Auto-moved to **Done**.`,
        );
        result.mergedCardIds.push(cardId);
        continue;
      }

      if (info.state === 'closed') {
        const alreadyAutoMovedForThisClosedPr =
          latest.prStatus?.state === 'closed' && latest.prStatus?.number === pr.number;
        const shouldAutoMoveClosed =
          !alreadyAutoMovedForThisClosedPr &&
          (latest.column === 'pr_review' || latest.column === 'request_ai_update');

        if (shouldAutoMoveClosed) {
          targetStore.updateCard(cardId, {
            column: 'triage',
            agentStatus: 'idle',
            prUrl: pr.canonicalUrl,
            prStatus: nextPrStatus,
          });
          targetStore.addComment(
            cardId,
            'agent',
            `🔒 PR #${pr.number} was closed without merging (${pr.canonicalUrl}). Auto-moved to **Triage**.`,
          );
          result.closedCardIds.push(cardId);
        } else if (hasPrStatusChanged(latest.prStatus, nextPrStatus)) {
          targetStore.updateCard(cardId, { prStatus: nextPrStatus });
          result.statusUpdatedCardIds.push(cardId);
        }
        continue;
      }

      // Open or draft PR: keep card in its column and persist live PR status metadata when changed.
      if (hasPrStatusChanged(latest.prStatus, nextPrStatus)) {
        targetStore.updateCard(cardId, { prStatus: nextPrStatus });
        result.statusUpdatedCardIds.push(cardId);
      }
    }
  }

  const afterCounts = countPrTracking(targetStore.getState().cards, defaultRepo);
  result.trackedPrCards = afterCounts.trackedPrCards;
  result.untrackedPrReviewCards = afterCounts.untrackedPrReviewCards;

  return result;
}

export function syncMergedPrs(options?: SyncOptions): Promise<SyncResult> {
  if (options?.cardId) {
    return runSyncMergedPrs(options);
  }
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
  private activeRuns = 0;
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
        const result = await runSyncMergedPrs({ ...options, now: options?.now ?? this.now });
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
          !this.status.inFlight && this.status.enabled && this.status.intervalMs > 0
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
          !this.status.inFlight && this.status.enabled && this.status.intervalMs > 0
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
