export type ColumnId =
  | 'triage'
  | 'todo'
  | 'in_progress'
  | 'pr_review'
  | 'request_ai_update'
  | 'done';

export interface ColumnDef {
  id: ColumnId;
  title: string;
  description: string;
}

export const DEFAULT_NEW_CARD_COLUMN: ColumnId = 'triage';

export const COLUMNS: ColumnDef[] = [
  { id: 'triage', title: 'Triage', description: 'New ideas & incoming tasks' },
  { id: 'todo', title: 'TODO', description: 'Ready for AI agent pickup' },
  { id: 'in_progress', title: 'In Progress', description: 'Agent is working' },
  { id: 'pr_review', title: 'PR Review', description: 'PR ready for human review' },
  { id: 'request_ai_update', title: 'Request AI Update', description: 'Needs follow-up changes' },
  { id: 'done', title: 'Done', description: 'Completed & merged' },
];

export interface Comment {
  id: string;
  author: 'user' | 'agent';
  text: string;
  createdAt: string;
}

export interface AgentProgress {
  activity: string;
  log: string;
  startedAt: string;
  updatedAt: string;
  model?: string;
  conversationId?: string;
}

export interface Card {
  id: string;
  title: string;
  description: string;
  column: ColumnId;
  prUrl?: string;
  agentStatus: 'idle' | 'queued' | 'running' | 'error';
  agentProgress?: AgentProgress;
  comments: Comment[];
  createdAt: string;
  updatedAt: string;
}

export interface RepoConfig {
  repoPath: string;
  repoPrompt: string;
  agentCommand: string;
  autoPickDelaySec: number;
}

export interface BoardState {
  config: RepoConfig;
  cards: Card[];
}
