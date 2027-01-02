import { Button } from 'braid-design-system';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  GitMerge,
  Play,
  RefreshCw,
  RotateCcw,
  Square,
  Trash2,
} from 'lucide-react';

import type { CardAction } from '../../shared/credit-error/credit-error';
import type { Card, CreditErrorInfo } from '../../shared/types';
import type {
  ResolveConflictButtonState,
  ResolveConflictFeedbackState,
} from '../resolve-conflict/resolve-conflict';

interface CardModalFooterProps {
  column: Card['column'];
  agentStatus: Card['agentStatus'];
  cardHasConflict: boolean;
  creditError: CreditErrorInfo | null;
  primaryAction: CardAction;
  resolvingNow: boolean;
  resolving: boolean;
  awaitingResolvePickup: boolean;
  startingRun: boolean;
  draftingPlan: boolean;
  canDraftPlan: boolean;
  stoppingAgent: boolean;
  resolveButton: ResolveConflictButtonState;
  resolveFeedback: ResolveConflictFeedbackState | null;
  onDelete: () => void;
  onStop: () => void;
  onDraftPlan: () => void;
  onResolveConflict: () => void;
  onRunPrimaryAction: () => void;
}

export function CardModalFooter({
  column,
  agentStatus,
  cardHasConflict,
  creditError,
  primaryAction,
  resolvingNow,
  resolving,
  awaitingResolvePickup,
  startingRun,
  draftingPlan,
  canDraftPlan,
  stoppingAgent,
  resolveButton,
  resolveFeedback,
  onDelete,
  onStop,
  onDraftPlan,
  onResolveConflict,
  onRunPrimaryAction,
}: CardModalFooterProps) {
  const showCreditAlert = Boolean(creditError) && !resolveFeedback?.spinning;
  const showResetHint = Boolean(
    creditError?.resetHint &&
    !creditError.message
      .toLowerCase()
      .includes(creditError.resetHint.replace(/\.$/, '').toLowerCase()),
  );
  const primaryButtonClass =
    primaryAction.variant === 'continue'
      ? 'btn btn-continue'
      : 'btn btn-primary';
  const primaryButtonDisabled =
    primaryAction.disabled || resolving || awaitingResolvePickup || startingRun;
  const primaryButtonLabel = startingRun
    ? primaryAction.mode === 'continue'
      ? 'Continuing...'
      : 'Starting...'
    : agentStatus === 'running' && resolvingNow
      ? 'Run Agent Now'
      : primaryAction.label;

  return (
    <>
      {showCreditAlert && creditError && (
        <div className="credit-alert" role="alert">
          <span className="modal-feedback-icon">
            <AlertTriangle size={15} />
          </span>
          <div className="modal-feedback-copy">
            <strong className="modal-feedback-title">Out of credit</strong>
            <span className="modal-feedback-detail">
              {creditError.message}
              {showResetHint ? ` ${creditError.resetHint}` : ''} Click{' '}
              <strong>Continue</strong> once credits are available to resume
              where the agent stopped.
            </span>
          </div>
        </div>
      )}

      {resolveFeedback && (
        <div
          className={`modal-feedback-banner modal-feedback-${resolveFeedback.tone}`}
          role={resolveFeedback.tone === 'error' ? 'alert' : 'status'}
          aria-live="polite"
        >
          <span className="modal-feedback-icon">
            {resolveFeedback.spinning ? (
              <RefreshCw size={15} className="spin" />
            ) : resolveFeedback.tone === 'success' ? (
              <CheckCircle2 size={15} />
            ) : (
              <AlertTriangle size={15} />
            )}
          </span>
          <div className="modal-feedback-copy">
            <strong className="modal-feedback-title">
              {resolveFeedback.title}
            </strong>
            <span className="modal-feedback-detail">
              {resolveFeedback.detail}
            </span>
          </div>
        </div>
      )}

      <div className="modal-footer">
        <Button
          type="button"
          size="small"
          tone="critical"
          variant="soft"
          onClick={onDelete}
        >
          <span className="braid-btn-inner">
            <Trash2 size={14} /> Delete
          </span>
        </Button>
        <div className="modal-footer-actions">
          {(agentStatus === 'running' || agentStatus === 'queued') && (
            <Button
              type="button"
              size="small"
              tone="critical"
              variant="solid"
              onClick={onStop}
              loading={stoppingAgent}
            >
              <span className="braid-btn-inner">
                {stoppingAgent ? (
                  <RefreshCw size={13} className="spin" />
                ) : (
                  <Square size={13} fill="currentColor" />
                )}
                {stoppingAgent
                  ? 'Stopping...'
                  : agentStatus === 'running'
                    ? 'Kill Agent'
                    : 'Cancel Queue'}
              </span>
            </Button>
          )}
          {resolveButton.visible && (
            <button
              type="button"
              className={`btn btn-warning ${resolveButton.active ? 'btn-warning-active' : cardHasConflict ? 'btn-conflict' : ''}`}
              onClick={onResolveConflict}
              disabled={resolveButton.disabled}
              title={resolveButton.title}
              aria-busy={resolveButton.active}
            >
              {resolveButton.active ? (
                <RefreshCw size={14} className="spin" />
              ) : (
                <GitMerge size={14} />
              )}
              {resolveButton.label}
            </button>
          )}
          {canDraftPlan && (
            <button
              type="button"
              className="btn"
              onClick={onDraftPlan}
              disabled={
                draftingPlan ||
                startingRun ||
                resolving ||
                awaitingResolvePickup
              }
              title="Ask the LLM to draft an implementation plan for review before making code changes"
            >
              {draftingPlan ? (
                <RefreshCw size={14} className="spin" />
              ) : (
                <ClipboardList size={14} />
              )}
              {draftingPlan ? 'Planning...' : 'Draft Plan'}
            </button>
          )}
          <button
            type="button"
            className={primaryButtonClass}
            onClick={onRunPrimaryAction}
            title={
              column === 'cancelled'
                ? 'Move card out of Cancelled to run the agent'
                : primaryAction.mode === 'continue'
                  ? 'Continue from where the agent paused due to credit/quota limits'
                  : undefined
            }
            disabled={primaryButtonDisabled}
          >
            {startingRun || (agentStatus === 'running' && !resolvingNow) ? (
              <RefreshCw size={14} className="spin" />
            ) : primaryAction.label === 'Retry' ? (
              <RotateCcw size={14} />
            ) : (
              <Play size={14} />
            )}
            {primaryButtonLabel}
          </button>
        </div>
      </div>
    </>
  );
}
