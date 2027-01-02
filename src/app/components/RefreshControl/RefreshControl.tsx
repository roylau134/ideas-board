import { Box } from 'braid-design-system';
import { AlertTriangle, Pause, Play, RefreshCw } from 'lucide-react';

import type { RefreshDisplayState } from '../../refresh-state/refresh-state.js';
import { cx } from '../../styles/cx';

import * as baseStyles from '../../styles/base.css';
import * as headerStyles from './RefreshControl.css';

export interface RefreshControlProps {
  display: RefreshDisplayState;
  autoRefreshEnabled: boolean;
  disabled: boolean;
  onRefreshNow: () => void;
  onToggleAutoRefresh: () => void;
}

export const RefreshControl = ({
  display,
  autoRefreshEnabled,
  disabled,
  onRefreshNow,
  onToggleAutoRefresh,
}: RefreshControlProps) => {
  const toggleLabel = autoRefreshEnabled
    ? 'Pause auto-refresh'
    : 'Resume auto-refresh';

  return (
    <Box
      className={cx(
        headerStyles.refreshPill,
        headerStyles.refreshState[display.phase],
      )}
      data-testid="refresh-pill"
      data-phase={display.phase}
      role="group"
      aria-label="Board refresh and auto-update"
    >
      <Box className={headerStyles.refreshPillRow}>
        <Box
          component="button"
          type="button"
          className={headerStyles.refreshTriggerBtn}
          data-testid="refresh-trigger-btn"
          onClick={onRefreshNow}
          disabled={disabled}
          title={display.tooltip}
          aria-label={display.actionLabel}
        >
          {display.phase === 'syncing' ? (
            <RefreshCw size={12} className={baseStyles.spin} />
          ) : display.phase === 'error' || display.phase === 'offline' ? (
            <AlertTriangle size={12} />
          ) : (
            <>
              {display.phase === 'active' && (
                <Box
                  component="span"
                  className={headerStyles.refreshDot}
                  aria-hidden="true"
                />
              )}
              <RefreshCw size={12} />
            </>
          )}
          <Box
            component="span"
            className={headerStyles.refreshLabel}
            data-testid="refresh-label"
          >
            {display.label}
          </Box>
          {display.detail && (
            <Box component="span" className={headerStyles.refreshDetail}>
              {display.detail}
            </Box>
          )}
        </Box>
        <Box
          component="button"
          type="button"
          className={headerStyles.refreshToggleBtn}
          data-testid="refresh-toggle-btn"
          onClick={onToggleAutoRefresh}
          title={toggleLabel}
          aria-label={toggleLabel}
          aria-pressed={!autoRefreshEnabled}
        >
          {autoRefreshEnabled ? <Pause size={10} /> : <Play size={10} />}
        </Box>
      </Box>
      <Box
        component="span"
        className={headerStyles.refreshProgressTrack}
        aria-hidden="true"
      >
        <Box
          component="span"
          className={headerStyles.refreshProgressFill}
          style={{ width: `${display.progressPct}%` }}
        />
      </Box>
    </Box>
  );
};
