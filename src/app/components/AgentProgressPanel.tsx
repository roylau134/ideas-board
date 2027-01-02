import { Activity, FileText } from 'lucide-react';
import { useState, type RefObject } from 'react';

import {
  formatBytes,
  type AgentProgressSummary,
} from '../../shared/progress/progress';
import type { AgentProgress, Card } from '../../shared/types';
import {
  collapseConsecutiveLogEntries,
  formatReadableActivity,
  formatReadableLogLine,
  type ReadableLogEntry,
} from '../log-format/log-format';
import { getAgentTaskModeLabel } from '../resolve-conflict/resolve-conflict';

import { InitialPromptModal } from './InitialPromptModal';

interface AgentProgressPanelProps {
  agentStatus: Card['agentStatus'];
  progress: AgentProgress;
  summary: AgentProgressSummary;
  stepsRef: RefObject<HTMLDivElement | null>;
}

export function AgentProgressPanel({
  agentStatus,
  progress,
  summary,
  stepsRef,
}: AgentProgressPanelProps) {
  const [showPromptModal, setShowPromptModal] = useState(false);
  const hasInitialPrompt = Boolean(progress.initialPrompt?.trim());
  const progressTitle =
    progress.mode === 'resolve_conflict'
      ? agentStatus === 'running'
        ? 'Resolving Merge Conflicts'
        : 'Last Conflict Resolution'
      : progress.mode === 'continue'
        ? agentStatus === 'running'
          ? 'Continuing from Comment'
          : 'Last Comment Continuation'
        : progress.mode === 'update'
          ? agentStatus === 'running'
            ? 'Updating Pull Request'
            : 'Last PR Update'
          : agentStatus === 'running'
            ? 'Live Agent Progress'
            : 'Last Agent Run';

  return (
    <div className={`progress-panel progress-panel-${summary.health}`}>
      <div className="progress-panel-header">
        <span className="progress-panel-title">
          <Activity size={14} />
          <strong>{progressTitle}</strong>
          <span className={`progress-badge progress-badge-${summary.health}`}>
            {agentStatus === 'running' && (
              <span className={`progress-dot progress-dot-${summary.health}`} />
            )}
            {summary.healthLabel}
          </span>
        </span>
        <span className="progress-panel-tags">
          {progress.mode !== 'implement' && (
            <span className={`progress-tag progress-tag-mode-${progress.mode}`}>
              {getAgentTaskModeLabel(progress.mode)}
            </span>
          )}
          <span className="progress-tag">{summary.phaseLabel}</span>
          {progress.streamFormat === 'stream-json' && (
            <span className="progress-tag">Live stream</span>
          )}
          {progress.reattachedAt && (
            <span
              className="progress-tag"
              title={`Reattached to detached agent after server reload at ${new Date(progress.reattachedAt).toLocaleString()}`}
            >
              reattached
            </span>
          )}
        </span>
      </div>

      <div className="progress-metrics">
        <div className="progress-metric">
          <span className="progress-metric-label">Elapsed</span>
          <strong>{summary.elapsedLabel}</strong>
        </div>
        <div className="progress-metric">
          <span className="progress-metric-label">Activity</span>
          <strong>{summary.activityStatusText}</strong>
        </div>
        <div className="progress-metric">
          <span className="progress-metric-label">Output</span>
          <strong>
            {progress.eventCount} events · {formatBytes(progress.outputBytes)}
          </strong>
        </div>
        {progress.pid !== undefined && (
          <div className="progress-metric">
            <span className="progress-metric-label">Process</span>
            <strong>PID {progress.pid}</strong>
          </div>
        )}
      </div>

      <div className="progress-current" title={progress.currentActivity}>
        {formatReadableActivity(progress.currentActivity)}
      </div>

      {progress.recentSteps.length > 0 && (
        <div className="progress-steps" ref={stepsRef}>
          {collapseConsecutiveLogEntries(
            progress.recentSteps
              .map((step) => formatReadableLogLine(step))
              .filter((entry): entry is ReadableLogEntry => entry !== null),
          ).map((entry, idx) => (
            <div
              key={`${idx}-${entry.raw}`}
              className={`progress-step progress-step-${entry.kind} progress-step-source-${entry.source}`}
              title={entry.raw}
            >
              <span
                className={`log-source-badge log-source-badge-${entry.source}`}
              >
                {entry.source === 'server' ? 'Server' : 'LLM'}
              </span>
              {entry.timestamp && (
                <span className="log-time">{entry.timestamp}</span>
              )}
              {entry.icon && <span className="log-icon">{entry.icon}</span>}
              <span className="log-text">{entry.text}</span>
              {entry.count && entry.count > 1 && (
                <span
                  className="log-repeat-badge"
                  title={`Repeated ${entry.count} times`}
                >
                  ×{entry.count}
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      {hasInitialPrompt && (
        <div className="progress-panel-footer">
          <button
            type="button"
            className="btn btn-sm progress-prompt-btn"
            onClick={() => setShowPromptModal(true)}
          >
            <FileText size={13} />
            View Initial Prompt
          </button>
        </div>
      )}

      {showPromptModal && hasInitialPrompt && (
        <InitialPromptModal
          progress={progress}
          onClose={() => setShowPromptModal(false)}
        />
      )}
    </div>
  );
}
