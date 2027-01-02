import type { AgentTaskMode } from '../../shared/types.js';

export interface AgentRunSpec {
  runId: string;
  cardId: string;
  mode: AgentTaskMode;
  command: string;
  streamFormat: 'stream-json' | 'text';
  initialPrompt?: string;
  cmd: string;
  args: string[];
  cwd: string;
  startedAt: string;
  progressCommentId?: string;
  initialLog: string;
  initialActivity: string;
  expectedGithubRepo?: string;
}

export interface RunnerMeta {
  runId: string;
  runnerPid: number;
  childPid: number | null;
  startedAt: string;
}

export interface StopSpec {
  reason: string;
  forceKillAfterMs: number;
  requestedAt: string;
}

export interface ExitMeta {
  code: number | null;
  signal: string | null;
  spawnError: string | null;
  stoppedBeforeSpawn?: boolean;
  finishedAt: string;
}

export interface ActiveRunHandle {
  cardId: string;
  runId: string;
  runDir: string;
  spec: AgentRunSpec;
  done: Promise<void>;
  stop: (options?: { reason?: string; forceKillAfterMs?: number }) => void;
  detach: () => void;
  getRunnerPid: () => number | undefined;
  getChildPid: () => number | undefined;
}

export interface QueuedAgentRequest {
  cardId: string;
  mode?: AgentTaskMode;
  triggerCommentId?: string;
  heartbeatIntervalMs?: number;
}

export interface AgentRecoveryResult {
  reattached: string[];
  finalized: string[];
  reconciled: string[];
}
