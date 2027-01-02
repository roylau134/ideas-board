import { Activity, FileText } from 'lucide-react';
import { useState, type RefObject } from 'react';

import {
  formatBytes,
  type AgentProgressSummary,
} from '../../../shared/progress/progress';
import type { AgentProgress, Card } from '../../../shared/types';
import {
  collapseConsecutiveLogEntries,
  formatReadableActivity,
  formatReadableLogLine,
  type ReadableLogEntry,
} from '../../log-format/log-format';
import { getAgentTaskModeLabel } from '../../resolve-conflict/resolve-conflict';
import { cx } from '../../styles/cx';
import { InitialPromptModal } from '../InitialPromptModal/InitialPromptModal';

import * as baseStyles from '../../styles/base.css';
import * as progressStyles from './AgentProgressPanel.css';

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
    <div
      className={cx(
        progressStyles.progressPanel,
        progressStyles.progressPanelState[
          summary.health as keyof typeof progressStyles.progressPanelState
        ],
      )}
      data-testid="progress-panel"
    >
      <div className={progressStyles.progressPanelHeader}>
        <span className={progressStyles.progressPanelTitle}>
          <Activity size={14} />
          <strong>{progressTitle}</strong>
          <span
            className={cx(
              progressStyles.progressBadge,
              progressStyles.progressBadgeState[
                summary.health as keyof typeof progressStyles.progressBadgeState
              ],
            )}
          >
            {agentStatus === 'running' && (
              <span
                className={cx(
                  progressStyles.progressDot,
                  progressStyles.progressDotHealth[
                    summary.health as keyof typeof progressStyles.progressDotHealth
                  ],
                )}
              />
            )}
            {summary.healthLabel}
          </span>
        </span>
        <span className={progressStyles.progressPanelTags}>
          {progress.mode !== 'implement' && (
            <span
              className={cx(
                progressStyles.progressTag,
                progressStyles.runModeVariant[progress.mode],
              )}
            >
              {getAgentTaskModeLabel(progress.mode)}
            </span>
          )}
          <span className={progressStyles.progressTag}>
            {summary.phaseLabel}
          </span>
          {progress.streamFormat === 'stream-json' && (
            <span className={progressStyles.progressTag}>Live stream</span>
          )}
          {progress.reattachedAt && (
            <span
              className={progressStyles.progressTag}
              title={`Reattached to detached agent after server reload at ${new Date(progress.reattachedAt).toLocaleString()}`}
            >
              reattached
            </span>
          )}
        </span>
      </div>

      <div className={progressStyles.progressMetrics}>
        <div className={progressStyles.progressMetric}>
          <span className={progressStyles.progressMetricLabel}>Elapsed</span>
          <strong>{summary.elapsedLabel}</strong>
        </div>
        <div className={progressStyles.progressMetric}>
          <span className={progressStyles.progressMetricLabel}>Activity</span>
          <strong>{summary.activityStatusText}</strong>
        </div>
        <div className={progressStyles.progressMetric}>
          <span className={progressStyles.progressMetricLabel}>Output</span>
          <strong>
            {progress.eventCount} events · {formatBytes(progress.outputBytes)}
          </strong>
        </div>
        {progress.pid !== undefined && (
          <div className={progressStyles.progressMetric}>
            <span className={progressStyles.progressMetricLabel}>Process</span>
            <strong>PID {progress.pid}</strong>
          </div>
        )}
      </div>

      <div
        className={progressStyles.progressCurrent}
        title={progress.currentActivity}
      >
        {formatReadableActivity(progress.currentActivity)}
      </div>

      {progress.recentSteps.length > 0 && (
        <div className={progressStyles.progressSteps} ref={stepsRef}>
          {collapseConsecutiveLogEntries(
            progress.recentSteps
              .map((step) => formatReadableLogLine(step))
              .filter((entry): entry is ReadableLogEntry => entry !== null),
          ).map((entry, idx) => (
            <div
              key={`${idx}-${entry.raw}`}
              className={cx(
                progressStyles.progressStep,
                progressStyles.progressStepKind[
                  entry.kind as keyof typeof progressStyles.progressStepKind
                ],
                entry.source === 'server' && progressStyles.logSourceServer,
              )}
              data-testid="progress-step"
              data-source={entry.source}
              title={entry.raw}
            >
              <span
                className={cx(
                  progressStyles.logSourceBadge,
                  progressStyles.logSourceBadgeVariant[entry.source],
                )}
                data-testid="log-source-badge"
                data-source={entry.source}
              >
                {entry.source === 'server' ? 'Server' : 'LLM'}
              </span>
              {entry.timestamp && (
                <span className={progressStyles.logTime}>
                  {entry.timestamp}
                </span>
              )}
              {entry.icon && (
                <span className={progressStyles.logIcon}>{entry.icon}</span>
              )}
              <span className={progressStyles.logText}>{entry.text}</span>
              {entry.count && entry.count > 1 && (
                <span
                  className={progressStyles.logRepeatBadge}
                  data-testid="log-repeat-badge"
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
        <div className={progressStyles.progressPanelFooter}>
          <button
            type="button"
            className={cx(
              baseStyles.btn,
              baseStyles.btnSm,
              progressStyles.progressPromptBtn,
            )}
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
