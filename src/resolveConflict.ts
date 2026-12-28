import { getAgentProgressSummary } from './progress.js';
import {
  canResolveConflict,
  type AgentTaskMode,
  type Card,
} from './types.js';

export interface ResolveConflictButtonState {
  visible: boolean;
  disabled: boolean;
  active: boolean;
  label: string;
  title: string;
}

export type ResolveConflictFeedbackTone = 'info' | 'running' | 'success' | 'warning' | 'error';

export interface ResolveConflictFeedbackState {
  tone: ResolveConflictFeedbackTone;
  spinning: boolean;
  title: string;
  detail: string;
}

export interface CardStatusBadge {
  label: string;
  variant: 'running' | 'resolving' | 'queued' | 'error';
  spinning: boolean;
}

export function getAgentTaskModeLabel(mode: AgentTaskMode): string {
  switch (mode) {
    case 'resolve_conflict':
      return 'Resolve Conflict';
    case 'update':
      return 'Update PR';
    case 'implement':
      return 'Implement';
  }
}

export function isResolvingConflict(
  card: Pick<Card, 'agentStatus' | 'agentProgress'>,
): boolean {
  return (
    card.agentStatus === 'running' &&
    card.agentProgress?.mode === 'resolve_conflict'
  );
}

export function getCardStatusBadge(
  card: Pick<Card, 'agentStatus' | 'agentProgress'>,
  options?: { resolvingStarting?: boolean },
): CardStatusBadge | null {
  if (options?.resolvingStarting || isResolvingConflict(card)) {
    return {
      label: options?.resolvingStarting && !isResolvingConflict(card)
        ? 'Starting conflict fix'
        : 'Resolving conflicts',
      variant: 'resolving',
      spinning: true,
    };
  }

  if (card.agentStatus === 'running') {
    const label =
      card.agentProgress?.mode === 'update' ? 'Updating PR' : 'Running';
    return {
      label,
      variant: 'running',
      spinning: true,
    };
  }

  if (card.agentStatus === 'queued') {
    return {
      label: 'Queued',
      variant: 'queued',
      spinning: false,
    };
  }

  if (card.agentStatus === 'error') {
    return {
      label: 'Error',
      variant: 'error',
      spinning: false,
    };
  }

  return null;
}

export function shouldApplyCardUpdate(current: Card, incoming: Card): boolean {
  const prevMs = Date.parse(current.updatedAt);
  const nextMs = Date.parse(incoming.updatedAt);
  if (!Number.isNaN(prevMs) && !Number.isNaN(nextMs)) {
    if (nextMs < prevMs) return false;
    if (nextMs > prevMs) return true;
  }

  // Same-millisecond tie-breaker: never roll back a completed/failed/stopped run to a still-running snapshot.
  const currentFinished = Boolean(current.agentProgress?.finishedAt);
  const incomingFinished = Boolean(incoming.agentProgress?.finishedAt);
  if (currentFinished && !incomingFinished && incoming.agentStatus === 'running') {
    return false;
  }
  if (incoming.comments.length < current.comments.length && incoming.agentStatus === 'running') {
    return false;
  }

  return true;
}

export function getResolveConflictButtonState(input: {
  card: Pick<Card, 'column' | 'prUrl' | 'agentStatus' | 'agentProgress'>;
  isRequesting: boolean;
  awaitingPickup: boolean;
}): ResolveConflictButtonState {
  const { card, isRequesting, awaitingPickup } = input;
  const runningConflictFix = isResolvingConflict(card);
  const starting = isRequesting || awaitingPickup;
  const active = starting || runningConflictFix;
  const retryableConflictRun =
    card.column === 'in_progress' && card.agentProgress?.mode === 'resolve_conflict';
  const visible = canResolveConflict(card) || active || retryableConflictRun;
  const otherAgentRunning = card.agentStatus === 'running' && !runningConflictFix;

  if (starting && !runningConflictFix) {
    return {
      visible,
      disabled: true,
      active: true,
      label: 'Starting...',
      title: 'Starting conflict resolution agent...',
    };
  }

  if (runningConflictFix) {
    return {
      visible,
      disabled: true,
      active: true,
      label: 'Resolving Conflicts...',
      title: 'Conflict resolution agent is currently running',
    };
  }

  if (otherAgentRunning) {
    return {
      visible,
      disabled: true,
      active: false,
      label: 'Resolve Conflict',
      title: 'Another agent run is already in progress for this card',
    };
  }

  return {
    visible,
    disabled: false,
    active: false,
    label: 'Resolve Conflict',
    title: 'Ask the AI agent to fetch the latest base branch, resolve merge conflicts, and push',
  };
}

export function getResolveConflictFeedbackState(input: {
  card: Pick<Card, 'column' | 'agentStatus' | 'agentProgress'>;
  isRequesting: boolean;
  awaitingPickup: boolean;
  triggeredInSession: boolean;
  actionError: string | null;
  nowMs?: number;
}): ResolveConflictFeedbackState | null {
  const {
    card,
    isRequesting,
    awaitingPickup,
    triggeredInSession,
    actionError,
    nowMs = Date.now(),
  } = input;

  if (actionError) {
    return {
      tone: 'error',
      spinning: false,
      title: 'Action failed',
      detail: actionError,
    };
  }

  const runningConflictFix = isResolvingConflict(card);

  if ((isRequesting || awaitingPickup) && !runningConflictFix) {
    return {
      tone: 'info',
      spinning: true,
      title: 'Starting conflict resolution…',
      detail: 'Sending request to local agent runner and moving card to In Progress.',
    };
  }

  if (runningConflictFix) {
    const progress = card.agentProgress;
    if (progress) {
      const summary = getAgentProgressSummary(progress, 'running', nowMs);
      const pidPart = progress.pid !== undefined ? ` · PID ${progress.pid}` : '';
      const activityPart = progress.currentActivity
        ? `${progress.currentActivity} (${summary.activityStatusText})`
        : summary.activityStatusText;
      return {
        tone: summary.health === 'possibly_stuck' ? 'warning' : 'running',
        spinning: true,
        title: `Resolving merge conflicts · ${summary.elapsedLabel}`,
        detail: `Moved to In Progress${pidPart} — ${activityPart}`,
      };
    }
    return {
      tone: 'running',
      spinning: true,
      title: 'Resolving merge conflicts',
      detail: 'Card moved to In Progress. Agent is working on merge conflicts.',
    };
  }

  if (triggeredInSession && card.agentProgress?.mode === 'resolve_conflict') {
    if (card.agentProgress.phase === 'completed' && card.agentStatus === 'idle') {
      return {
        tone: 'success',
        spinning: false,
        title: 'Merge conflicts resolved',
        detail: 'Agent finished cleanly and moved the card back to PR Review.',
      };
    }
    if (card.agentProgress.phase === 'stopped') {
      return {
        tone: 'warning',
        spinning: false,
        title: 'Conflict resolution stopped',
        detail: card.agentProgress.currentActivity || 'Stopped before completion.',
      };
    }
    if (card.agentProgress.phase === 'error' || card.agentStatus === 'error') {
      return {
        tone: 'error',
        spinning: false,
        title: 'Conflict resolution failed',
        detail:
          card.agentProgress.currentActivity ||
          'Review the error output in Comments above and retry.',
      };
    }
  }

  return null;
}
