import { Box, Button } from 'braid-design-system';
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

import type { CardAction } from '../../../shared/credit-error/credit-error';
import type { Card, CreditErrorInfo } from '../../../shared/types';
import type {
  ResolveConflictButtonState,
  ResolveConflictFeedbackState,
} from '../../resolve-conflict/resolve-conflict';
import { cx } from '../../styles/cx';

import * as baseStyles from '../../styles/base.css';
import * as modalStyles from '../../styles/modal.css';
import * as feedbackStyles from './CardModalFooter.css';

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
      ? cx(baseStyles.btn, baseStyles.btnContinue, modalStyles.modalFooterBtn)
      : primaryAction.variant === 'approve'
        ? cx(baseStyles.btn, baseStyles.btnApprove, modalStyles.modalFooterBtn)
        : cx(baseStyles.btn, baseStyles.btnPrimary, modalStyles.modalFooterBtn);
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
        <div
          className={feedbackStyles.creditAlert}
          data-testid="credit-alert"
          role="alert"
        >
          <span className={feedbackStyles.modalFeedbackIcon}>
            <AlertTriangle size={15} />
          </span>
          <div className={feedbackStyles.modalFeedbackCopy}>
            <strong className={feedbackStyles.modalFeedbackTitle}>
              Out of credit
            </strong>
            <span className={feedbackStyles.modalFeedbackDetail}>
              {creditError.message}
              {showResetHint ? ` ${creditError.resetHint}` : ''} Click{' '}
              <strong className={feedbackStyles.creditAlertStrong}>
                Continue
              </strong>{' '}
              once credits are available to resume where the agent stopped.
            </span>
          </div>
        </div>
      )}

      {resolveFeedback && (
        <div
          className={cx(
            feedbackStyles.modalFeedbackBanner,
            feedbackStyles.modalFeedbackTone[resolveFeedback.tone],
          )}
          data-testid="modal-feedback-banner"
          data-tone={resolveFeedback.tone}
          role={resolveFeedback.tone === 'error' ? 'alert' : 'status'}
          aria-live="polite"
        >
          <span className={feedbackStyles.modalFeedbackIcon}>
            {resolveFeedback.spinning ? (
              <RefreshCw size={15} className={baseStyles.spin} />
            ) : resolveFeedback.tone === 'success' ? (
              <CheckCircle2 size={15} />
            ) : (
              <AlertTriangle size={15} />
            )}
          </span>
          <div className={feedbackStyles.modalFeedbackCopy}>
            <strong className={feedbackStyles.modalFeedbackTitle}>
              {resolveFeedback.title}
            </strong>
            <span className={feedbackStyles.modalFeedbackDetail}>
              {resolveFeedback.detail}
            </span>
          </div>
        </div>
      )}

      <div className={modalStyles.modalFooter} data-testid="modal-footer">
        <Box flexShrink={0}>
          <Button
            type="button"
            size="small"
            tone="critical"
            variant="soft"
            onClick={onDelete}
          >
            <span className={baseStyles.braidBtnInner}>
              <Trash2 size={14} /> Delete
            </span>
          </Button>
        </Box>
        <div className={modalStyles.modalFooterActions}>
          {(agentStatus === 'running' || agentStatus === 'queued') && (
            <Box flexShrink={0}>
              <Button
                type="button"
                size="small"
                tone="critical"
                variant="solid"
                onClick={onStop}
                loading={stoppingAgent}
              >
                <span className={baseStyles.braidBtnInner}>
                  {stoppingAgent ? (
                    <RefreshCw size={13} className={baseStyles.spin} />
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
            </Box>
          )}
          {resolveButton.visible && (
            <button
              type="button"
              className={cx(
                baseStyles.btn,
                baseStyles.btnWarning,
                modalStyles.modalFooterBtn,
                resolveButton.active
                  ? baseStyles.btnWarningActive
                  : cardHasConflict && baseStyles.btnConflict,
              )}
              data-testid="resolve-conflict-btn"
              onClick={onResolveConflict}
              disabled={resolveButton.disabled}
              title={resolveButton.title}
              aria-busy={resolveButton.active}
            >
              {resolveButton.active ? (
                <RefreshCw size={14} className={baseStyles.spin} />
              ) : (
                <GitMerge size={14} />
              )}
              {resolveButton.label}
            </button>
          )}
          {canDraftPlan && (
            <button
              type="button"
              className={cx(baseStyles.btn, modalStyles.modalFooterBtn)}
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
                <RefreshCw size={14} className={baseStyles.spin} />
              ) : (
                <ClipboardList size={14} />
              )}
              {draftingPlan ? 'Planning...' : 'Draft Plan'}
            </button>
          )}
          <button
            type="button"
            className={primaryButtonClass}
            data-testid="primary-action-btn"
            data-variant={primaryAction.variant}
            onClick={onRunPrimaryAction}
            title={
              column === 'cancelled'
                ? 'Move card out of Cancelled to run the agent'
                : primaryAction.mode === 'continue'
                  ? 'Continue from where the agent paused due to credit/quota limits'
                  : primaryAction.variant === 'approve'
                    ? 'Approve this plan and start implementing code changes'
                    : undefined
            }
            disabled={primaryButtonDisabled}
          >
            {startingRun || (agentStatus === 'running' && !resolvingNow) ? (
              <RefreshCw size={14} className={baseStyles.spin} />
            ) : primaryAction.variant === 'approve' ? (
              <CheckCircle2 size={14} />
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
