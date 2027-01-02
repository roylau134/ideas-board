import { Box, Strong } from 'braid-design-system';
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

export const AgentProgressPanel = ({
  agentStatus,
  progress,
  summary,
  stepsRef,
}: AgentProgressPanelProps) => {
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
    <Box
      className={cx(
        progressStyles.progressPanel,
        progressStyles.progressPanelState[
          summary.health as keyof typeof progressStyles.progressPanelState
        ],
      )}
      data-testid="progress-panel"
    >
      <Box className={progressStyles.progressPanelHeader}>
        <Box component="span" className={progressStyles.progressPanelTitle}>
          <Activity size={14} />
          <Strong>{progressTitle}</Strong>
          <Box
            component="span"
            className={cx(
              progressStyles.progressBadge,
              progressStyles.progressBadgeState[
                summary.health as keyof typeof progressStyles.progressBadgeState
              ],
            )}
          >
            {agentStatus === 'running' && (
              <Box
                component="span"
                className={cx(
                  progressStyles.progressDot,
                  progressStyles.progressDotHealth[
                    summary.health as keyof typeof progressStyles.progressDotHealth
                  ],
                )}
              />
            )}
            {summary.healthLabel}
          </Box>
        </Box>
        <Box component="span" className={progressStyles.progressPanelTags}>
          {progress.mode !== 'implement' && (
            <Box
              component="span"
              className={cx(
                progressStyles.progressTag,
                progressStyles.runModeVariant[progress.mode],
              )}
            >
              {getAgentTaskModeLabel(progress.mode)}
            </Box>
          )}
          <Box component="span" className={progressStyles.progressTag}>
            {summary.phaseLabel}
          </Box>
          {progress.streamFormat === 'stream-json' && (
            <Box component="span" className={progressStyles.progressTag}>
              Live stream
            </Box>
          )}
          {progress.reattachedAt && (
            <Box
              component="span"
              className={progressStyles.progressTag}
              title={`Reattached to detached agent after server reload at ${new Date(progress.reattachedAt).toLocaleString()}`}
            >
              reattached
            </Box>
          )}
        </Box>
      </Box>

      <Box className={progressStyles.progressMetrics}>
        <Box className={progressStyles.progressMetric}>
          <Box component="span" className={progressStyles.progressMetricLabel}>
            Elapsed
          </Box>
          <Strong>{summary.elapsedLabel}</Strong>
        </Box>
        <Box className={progressStyles.progressMetric}>
          <Box component="span" className={progressStyles.progressMetricLabel}>
            Activity
          </Box>
          <Strong>{summary.activityStatusText}</Strong>
        </Box>
        <Box className={progressStyles.progressMetric}>
          <Box component="span" className={progressStyles.progressMetricLabel}>
            Output
          </Box>
          <Strong>
            {progress.eventCount} events · {formatBytes(progress.outputBytes)}
          </Strong>
        </Box>
        {progress.pid !== undefined && (
          <Box className={progressStyles.progressMetric}>
            <Box
              component="span"
              className={progressStyles.progressMetricLabel}
            >
              Process
            </Box>
            <Strong>PID {progress.pid}</Strong>
          </Box>
        )}
      </Box>

      <Box
        className={progressStyles.progressCurrent}
        title={progress.currentActivity}
      >
        {formatReadableActivity(progress.currentActivity)}
      </Box>

      {progress.recentSteps.length > 0 && (
        <Box className={progressStyles.progressSteps} ref={stepsRef}>
          {collapseConsecutiveLogEntries(
            progress.recentSteps
              .map((step) => formatReadableLogLine(step))
              .filter((entry): entry is ReadableLogEntry => entry !== null),
          ).map((entry, idx) => (
            <Box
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
              <Box
                component="span"
                className={cx(
                  progressStyles.logSourceBadge,
                  progressStyles.logSourceBadgeVariant[entry.source],
                )}
                data-testid="log-source-badge"
                data-source={entry.source}
              >
                {entry.source === 'server' ? 'Server' : 'LLM'}
              </Box>
              {entry.timestamp && (
                <Box component="span" className={progressStyles.logTime}>
                  {entry.timestamp}
                </Box>
              )}
              {entry.icon && (
                <Box component="span" className={progressStyles.logIcon}>
                  {entry.icon}
                </Box>
              )}
              <Box component="span" className={progressStyles.logText}>
                {entry.text}
              </Box>
              {entry.count && entry.count > 1 && (
                <Box
                  component="span"
                  className={progressStyles.logRepeatBadge}
                  data-testid="log-repeat-badge"
                  title={`Repeated ${entry.count} times`}
                >
                  ×{entry.count}
                </Box>
              )}
            </Box>
          ))}
        </Box>
      )}

      {hasInitialPrompt && (
        <Box className={progressStyles.progressPanelFooter}>
          <Box
            component="button"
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
          </Box>
        </Box>
      )}

      {showPromptModal && hasInitialPrompt && (
        <InitialPromptModal
          progress={progress}
          onClose={() => setShowPromptModal(false)}
        />
      )}
    </Box>
  );
};
