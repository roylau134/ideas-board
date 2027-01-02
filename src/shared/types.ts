export type ColumnId =
  | 'triage'
  | 'todo'
  | 'plan_review'
  | 'in_progress'
  | 'pr_review'
  | 'request_ai_update'
  | 'done'
  | 'cancelled';

export const isTerminalColumn = (column: ColumnId): boolean => {
  return column === 'done' || column === 'cancelled';
};

export const isPreImplementationColumn = (column: ColumnId): boolean => {
  return column === 'triage' || column === 'todo' || column === 'plan_review';
};

export interface ColumnDef {
  id: ColumnId;
  title: string;
  description: string;
}

export const DEFAULT_NEW_CARD_COLUMN: ColumnId = 'triage';
export const DEFAULT_MAX_CONCURRENT_CARDS = 2;

export const normalizeMaxConcurrentCards = (value: unknown): number => {
  if (typeof value === 'boolean' || value === null || value === undefined) {
    return DEFAULT_MAX_CONCURRENT_CARDS;
  }
  if (typeof value === 'string' && value.trim() === '') {
    return DEFAULT_MAX_CONCURRENT_CARDS;
  }
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) {
    return DEFAULT_MAX_CONCURRENT_CARDS;
  }
  return Math.max(1, Math.floor(num));
};

export const AUTO_REFRESH_INTERVAL_MS = 30_000;

export const COLUMNS: ColumnDef[] = [
  { id: 'triage', title: 'Triage', description: 'New ideas & incoming tasks' },
  { id: 'todo', title: 'TODO', description: 'Ready for AI agent pickup' },
  {
    id: 'plan_review',
    title: 'Plan Review',
    description: 'Implementation plan awaiting approval',
  },
  { id: 'in_progress', title: 'In Progress', description: 'Agent is working' },
  {
    id: 'pr_review',
    title: 'PR Review',
    description: 'PR ready for human review',
  },
  {
    id: 'request_ai_update',
    title: 'Request AI Update',
    description: 'Needs follow-up changes',
  },
  { id: 'done', title: 'Done', description: 'Completed & merged' },
  {
    id: 'cancelled',
    title: 'Cancelled',
    description: 'Cancelled — will not move forward',
  },
];

export interface Comment {
  id: string;
  author: 'user' | 'agent' | 'system';
  text: string;
  createdAt: string;
}

export type AgentProgressPhase =
  | 'starting'
  | 'thinking'
  | 'tool_use'
  | 'responding'
  | 'running'
  | 'completed'
  | 'stopped'
  | 'out_of_credit'
  | 'error';

export type AgentProgressHealth = 'active' | 'quiet' | 'possibly_stuck';

export interface AgentProgress {
  pid?: number;
  runId?: string;
  mode: AgentTaskMode;
  command: string;
  streamFormat: 'stream-json' | 'text';
  initialPrompt?: string;
  startedAt: string;
  lastActivityAt: string;
  lastHeartbeatAt: string;
  phase: AgentProgressPhase;
  currentActivity: string;
  eventCount: number;
  outputBytes: number;
  recentSteps: string[];
  finishedAt?: string;
  reattachedAt?: string;
}

export type PrLifecycleState = 'open' | 'draft' | 'merged' | 'closed';

export type PrMergeability = 'mergeable' | 'conflicting' | 'unknown';

export type PrReviewDecision =
  'approved' | 'changes_requested' | 'review_required' | 'none';

export interface CardPrStatus {
  number: number;
  state: PrLifecycleState;
  mergeable?: PrMergeability;
  reviewDecision?: PrReviewDecision;
  headRefName?: string;
  checkedAt: string;
}

export type AgentStatus =
  'idle' | 'queued' | 'running' | 'error' | 'out_of_credit';

export type RunMode = 'run' | 'continue';

export interface CreditErrorInfo {
  message: string;
  resetHint?: string;
  detectedAt: string;
}

export type PlanStatus = 'awaiting_approval' | 'approved';

export interface CardPlan {
  content: string;
  status: PlanStatus;
  generatedAt: string;
  updatedAt?: string;
  approvedAt?: string;
}

export interface Card {
  id: string;
  key?: string;
  repoId?: string;
  title: string;
  description: string;
  column: ColumnId;
  prUrl?: string;
  prStatus?: CardPrStatus;
  plan?: CardPlan;
  agentStatus: AgentStatus;
  creditError?: CreditErrorInfo;
  agentProgress?: AgentProgress;
  comments: Comment[];
  createdAt: string;
  updatedAt: string;
}

export interface LlmModelOption {
  id: string;
  label: string;
  source?: string;
}

export interface LocalModelsState {
  models: LlmModelOption[];
  scannedAt: string | null;
  source?: string;
  command?: string;
  error?: string;
}

export interface RepoEntry {
  id: string;
  name: string;
  path: string;
  prompt: string;
  color?: string;
}

export interface RepoConfig {
  repoPath: string;
  repoPrompt: string;
  repos?: RepoEntry[];
  defaultRepoId?: string;
  agentCommand: string;
  agentModel?: string;
  cardKeyPrefix?: string;
  autoPickDelaySec: number;
  autoPickupPaused: boolean;
  maxConcurrentCards: number;
  requirePlanApproval: boolean;
}

export interface PickupToggleResponse {
  ok: boolean;
  autoPickupPaused: boolean;
  cancelledCardIds: string[];
  scheduledCardIds: string[];
  config: RepoConfig;
}

export type AgentTaskMode =
  'plan' | 'implement' | 'update' | 'resolve_conflict' | 'continue';

export const canResolveConflict = (
  card: Pick<Card, 'column' | 'prUrl'>,
): boolean => {
  if (card.column === 'cancelled') return false;
  return (
    card.column === 'pr_review' ||
    card.column === 'request_ai_update' ||
    Boolean(card.prUrl?.trim())
  );
};

export type SyncRunStatus = 'idle' | 'syncing' | 'ok' | 'error' | 'disabled';

export interface SyncError {
  repo: string;
  message: string;
}

export interface SyncStatus {
  enabled: boolean;
  intervalMs: number;
  status: SyncRunStatus;
  inFlight: boolean;
  lastStartedAt: string | null;
  lastCompletedAt: string | null;
  nextSyncAt: string | null;
  checkedRepos: number;
  trackedPrCards: number;
  untrackedPrReviewCards: number;
  lastMergedCount: number;
  lastMergedCardIds: string[];
  lastClosedCount?: number;
  lastClosedCardIds?: string[];
  lastDiscoveredCount?: number;
  lastStatusUpdatedCount?: number;
  errors: SyncError[];
}

export interface BoardState {
  config: RepoConfig;
  cards: Card[];
  nextCardNumber?: number;
  syncStatus?: SyncStatus;
  localModels?: LocalModelsState;
}
