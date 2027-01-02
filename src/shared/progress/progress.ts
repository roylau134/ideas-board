import type {
  AgentProgress,
  AgentProgressHealth,
  AgentProgressPhase,
  Card,
} from '../types.js';

export const QUIET_THRESHOLD_MS = 30_000;
export const STUCK_THRESHOLD_MS = 120_000;
export const DEFAULT_HEARTBEAT_INTERVAL_MS = 15_000;

export type AgentProgressDisplayHealth =
  AgentProgressHealth | 'done' | 'stopped' | 'out_of_credit' | 'error';

export interface AgentProgressSummary {
  elapsedMs: number;
  idleMs: number;
  elapsedLabel: string;
  idleLabel: string;
  health: AgentProgressDisplayHealth;
  healthLabel: string;
  phaseLabel: string;
  activityStatusText: string;
}

export const formatDuration = (ms: number): string => {
  if (!Number.isFinite(ms) || ms <= 0) {
    return '0s';
  }
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    return `${hours}h ${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`;
  }
  if (minutes > 0) {
    return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
  }
  return `${seconds}s`;
};

export const formatBytes = (bytes: number): string => {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

export const getPhaseLabel = (phase: AgentProgressPhase): string => {
  switch (phase) {
    case 'starting':
      return 'Starting';
    case 'thinking':
      return 'Thinking';
    case 'tool_use':
      return 'Running tool';
    case 'responding':
      return 'Responding';
    case 'running':
      return 'Running';
    case 'completed':
      return 'Completed';
    case 'stopped':
      return 'Stopped';
    case 'out_of_credit':
      return 'Out of credit';
    case 'error':
      return 'Error';
  }
};

export const getAgentProgressHealth = (
  idleMs: number,
  options?: { quietThresholdMs?: number; stuckThresholdMs?: number },
): AgentProgressHealth => {
  const quietMs = options?.quietThresholdMs ?? QUIET_THRESHOLD_MS;
  const stuckMs = options?.stuckThresholdMs ?? STUCK_THRESHOLD_MS;
  if (idleMs >= stuckMs) return 'possibly_stuck';
  if (idleMs >= quietMs) return 'quiet';
  return 'active';
};

export const getAgentProgressSummary = (
  progress: AgentProgress,
  agentStatus: Card['agentStatus'],
  nowMs: number = Date.now(),
  options?: { quietThresholdMs?: number; stuckThresholdMs?: number },
): AgentProgressSummary => {
  const startedMs = Date.parse(progress.startedAt);
  const lastActivityMs = Date.parse(progress.lastActivityAt);
  const finishedMs = progress.finishedAt
    ? Date.parse(progress.finishedAt)
    : Number.NaN;
  const referenceMs =
    agentStatus === 'running' || Number.isNaN(finishedMs) ? nowMs : finishedMs;

  const elapsedMs = Number.isNaN(startedMs)
    ? 0
    : Math.max(0, referenceMs - startedMs);
  const idleMs = Number.isNaN(lastActivityMs)
    ? elapsedMs
    : Math.max(0, referenceMs - lastActivityMs);

  const elapsedLabel = formatDuration(elapsedMs);
  const idleLabel = formatDuration(idleMs);
  const phaseLabel = getPhaseLabel(progress.phase);

  if (agentStatus === 'running') {
    const health = getAgentProgressHealth(idleMs, options);
    const healthLabel =
      health === 'active'
        ? 'Active'
        : health === 'quiet'
          ? 'Working quietly'
          : 'Possibly stuck';

    let activityStatusText: string;
    if (progress.eventCount === 0) {
      activityStatusText =
        health === 'possibly_stuck'
          ? `No output yet (${idleLabel}) — may be stuck`
          : `Waiting for first output (${idleLabel})`;
    } else if (health === 'possibly_stuck') {
      activityStatusText = `No output for ${idleLabel} — may be stuck`;
    } else if (health === 'quiet') {
      activityStatusText = `No output for ${idleLabel} (still running)`;
    } else if (idleMs < 2000) {
      activityStatusText = 'Active just now';
    } else {
      activityStatusText = `Last output ${idleLabel} ago`;
    }

    return {
      elapsedMs,
      idleMs,
      elapsedLabel,
      idleLabel,
      health,
      healthLabel,
      phaseLabel,
      activityStatusText,
    };
  }

  let health: AgentProgressDisplayHealth;
  let healthLabel: string;
  if (progress.phase === 'stopped') {
    health = 'stopped';
    healthLabel = 'Stopped';
  } else if (
    agentStatus === 'out_of_credit' ||
    progress.phase === 'out_of_credit'
  ) {
    health = 'out_of_credit';
    healthLabel = 'Out of credit';
  } else if (agentStatus === 'error' || progress.phase === 'error') {
    health = 'error';
    healthLabel = 'Failed';
  } else {
    health = 'done';
    healthLabel = 'Completed';
  }

  return {
    elapsedMs,
    idleMs,
    elapsedLabel,
    idleLabel,
    health,
    healthLabel,
    phaseLabel,
    activityStatusText: `Finished in ${elapsedLabel}`,
  };
};
