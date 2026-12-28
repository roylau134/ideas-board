import {
  AlertTriangle,
  CheckCircle2,
  GitMerge,
  Play,
  RefreshCw,
  Square,
  Trash2,
} from 'lucide-react';
import type { Card } from '../../shared/types';
import type {
  ResolveConflictButtonState,
  ResolveConflictFeedbackState,
} from '../resolve-conflict';

interface CardModalFooterProps {
  column: Card['column'];
  agentStatus: Card['agentStatus'];
  cardHasConflict: boolean;
  resolvingNow: boolean;
  resolving: boolean;
  awaitingResolvePickup: boolean;
  startingRun: boolean;
  stoppingAgent: boolean;
  resolveButton: ResolveConflictButtonState;
  resolveFeedback: ResolveConflictFeedbackState | null;
  onDelete: () => void;
  onStop: () => void;
  onResolveConflict: () => void;
  onRunNow: () => void;
}

export function CardModalFooter({
  column,
  agentStatus,
  cardHasConflict,
  resolvingNow,
  resolving,
  awaitingResolvePickup,
  startingRun,
  stoppingAgent,
  resolveButton,
  resolveFeedback,
  onDelete,
  onStop,
  onResolveConflict,
  onRunNow,
}: CardModalFooterProps) {
  return (
    <>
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
            <strong className="modal-feedback-title">{resolveFeedback.title}</strong>
            <span className="modal-feedback-detail">{resolveFeedback.detail}</span>
          </div>
        </div>
      )}

      <div className="modal-footer">
        <button type="button" className="btn btn-danger" onClick={onDelete}>
          <Trash2 size={14} /> Delete
        </button>
        <div className="modal-footer-actions">
          {(agentStatus === 'running' || agentStatus === 'queued') && (
            <button
              type="button"
              className="btn btn-danger"
              onClick={onStop}
              disabled={stoppingAgent}
            >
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
            </button>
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
          <button
            type="button"
            className="btn btn-primary"
            onClick={onRunNow}
            title={
              column === 'cancelled'
                ? 'Move card out of Cancelled to run the agent'
                : undefined
            }
            disabled={
              column === 'cancelled' ||
              agentStatus === 'running' ||
              resolving ||
              awaitingResolvePickup ||
              startingRun
            }
          >
            {startingRun || (agentStatus === 'running' && !resolvingNow) ? (
              <>
                <RefreshCw size={14} className="spin" />
                {startingRun ? 'Starting...' : 'Running...'}
              </>
            ) : (
              <>
                <Play size={14} /> Run Agent Now
              </>
            )}
          </button>
        </div>
      </div>
    </>
  );
}
