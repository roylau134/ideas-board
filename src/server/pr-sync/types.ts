import type {
  PrLifecycleState,
  PrMergeability,
  PrReviewDecision,
  SyncError,
  SyncStatus,
} from '../../shared/types.js';
import type { store as defaultStore } from '../store.js';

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
