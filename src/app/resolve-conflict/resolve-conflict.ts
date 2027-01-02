import { isCardOutOfCredit } from '../../shared/credit-error/credit-error.js';
import { getAgentProgressSummary } from '../../shared/progress/progress.js';
import {
  canResolveConflict,
  isTerminalColumn,
  type AgentTaskMode,
  type Card,
} from '../../shared/types.js';
import { hasPrConflict } from '../refresh-state/refresh-state.js';

export interface ResolveConflictButtonState {
  visible: boolean;
  disabled: boolean;
  active: boolean;
  label: string;
  title: string;
}

export interface CardResolveConflictButtonState {
  visible: boolean;
  disabled: boolean;
  active: boolean;
  label: string;
  title: string;
}

export type ResolveConflictFeedbackTone =
  'info' | 'running' | 'success' | 'warning' | 'error';

export interface ResolveConflictFeedbackState {
  tone: ResolveConflictFeedbackTone;
  spinning: boolean;
  title: string;
  detail: string;
}

export interface CardStatusBadge {
  label: string;
  variant:
    | 'running'
    | 'resolving'
    | 'queued'
    | 'out_of_credit'
    | 'error'
    | 'plan_ready';
  spinning: boolean;
}

export const getAgentTaskModeLabel = (mode: AgentTaskMode): string => {
  switch (mode) {
    case 'plan':
      return 'Plan';
    case 'resolve_conflict':
      return 'Resolve Conflict';
    case 'continue':
      return 'Continue';
    case 'update':
      return 'Update PR';
    case 'implement':
      return 'Implement';
  }
};

export const isResolvingConflict = (
  card: Pick<Card, 'agentStatus' | 'agentProgress'>,
): boolean => {
  return (
    card.agentStatus === 'running' &&
    card.agentProgress?.mode === 'resolve_conflict'
  );
};

export const getCardStatusBadge = (
  card: Pick<Card, 'agentStatus' | 'agentProgress'> &
    Partial<
      Pick<Card, 'column' | 'plan' | 'creditError' | 'comments' | 'updatedAt'>
    >,
  options?: { resolvingStarting?: boolean },
): CardStatusBadge | null => {
  if (options?.resolvingStarting || isResolvingConflict(card)) {
    return {
      label:
        options?.resolvingStarting && !isResolvingConflict(card)
          ? 'Starting conflict fix'
          : 'Resolving conflicts',
      variant: 'resolving',
      spinning: true,
    };
  }

  if (card.agentStatus === 'running') {
    const label =
      card.agentProgress?.mode === 'plan'
        ? 'Planning'
        : card.agentProgress?.mode === 'update'
          ? 'Updating PR'
          : card.agentProgress?.mode === 'continue'
            ? 'Continuing'
            : 'Running';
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

  if (
    isCardOutOfCredit({
      agentStatus: card.agentStatus,
      creditError: card.creditError,
      comments: card.comments ?? [],
      updatedAt: card.updatedAt ?? '',
    })
  ) {
    return {
      label: 'Out of credit',
      variant: 'out_of_credit',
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

  if (
    card.column === 'plan_review' ||
    (card.plan?.status === 'awaiting_approval' &&
      card.column !== 'done' &&
      card.column !== 'cancelled')
  ) {
    return {
      label: 'Plan ready',
      variant: 'plan_ready',
      spinning: false,
    };
  }

  return null;
};

export const getResolveConflictButtonState = (input: {
  card: Pick<Card, 'column' | 'prUrl' | 'agentStatus' | 'agentProgress'>;
  isRequesting: boolean;
  awaitingPickup: boolean;
}): ResolveConflictButtonState => {
  const { card, isRequesting, awaitingPickup } = input;
  const runningConflictFix = isResolvingConflict(card);
  const starting = isRequesting || awaitingPickup;
  const active = starting || runningConflictFix;
  const retryableConflictFix =
    !isTerminalColumn(card.column) &&
    card.agentProgress?.mode === 'resolve_conflict';
  const visible = canResolveConflict(card) || active || retryableConflictFix;
  const otherAgentRunning =
    card.agentStatus === 'running' && !runningConflictFix;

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
    title:
      'Ask the AI agent to fetch the latest base branch, resolve merge conflicts, and push',
  };
};

export const getCardResolveConflictButtonState = (input: {
  card: Pick<Card, 'column' | 'prStatus' | 'agentStatus' | 'agentProgress'>;
  isRequesting: boolean;
}): CardResolveConflictButtonState => {
  const { card, isRequesting } = input;
  const runningConflictFix = isResolvingConflict(card);

  if (runningConflictFix) {
    return {
      visible: false,
      disabled: true,
      active: true,
      label: 'Resolving...',
      title: 'Conflict resolution agent is currently running',
    };
  }

  if (isRequesting) {
    return {
      visible: true,
      disabled: true,
      active: true,
      label: 'Starting...',
      title: 'Starting conflict resolution agent...',
    };
  }

  if (!hasPrConflict(card)) {
    return {
      visible: false,
      disabled: true,
      active: false,
      label: 'Resolve Conflict',
      title: '',
    };
  }

  if (card.agentStatus === 'running') {
    return {
      visible: true,
      disabled: true,
      active: false,
      label: 'Resolve Conflict',
      title: 'Another agent run is already in progress for this card',
    };
  }

  return {
    visible: true,
    disabled: false,
    active: false,
    label: 'Resolve Conflict',
    title:
      'Merge conflicts detected — click to ask AI agent to resolve conflicts',
  };
};

export const getResolveConflictFeedbackState = (input: {
  card: Pick<Card, 'column' | 'agentStatus' | 'agentProgress'>;
  isRequesting: boolean;
  awaitingPickup: boolean;
  triggeredInSession: boolean;
  actionError: string | null;
  nowMs?: number;
}): ResolveConflictFeedbackState | null => {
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
      detail:
        'Sending request to local agent runner and moving card to In Progress.',
    };
  }

  if (runningConflictFix) {
    const progress = card.agentProgress;
    if (progress) {
      const summary = getAgentProgressSummary(progress, 'running', nowMs);
      const pidPart =
        progress.pid !== undefined ? ` · PID ${progress.pid}` : '';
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
    if (
      card.agentProgress.phase === 'completed' &&
      card.agentStatus === 'idle'
    ) {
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
        detail:
          card.agentProgress.currentActivity || 'Stopped before completion.',
      };
    }
    if (
      card.agentStatus === 'out_of_credit' ||
      card.agentProgress.phase === 'out_of_credit'
    ) {
      return null;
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
};
