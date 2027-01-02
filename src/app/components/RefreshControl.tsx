import { AlertTriangle, Pause, Play, RefreshCw } from 'lucide-react';

import type { RefreshDisplayState } from '../refresh-state/refresh-state.js';

export interface RefreshControlProps {
  display: RefreshDisplayState;
  autoRefreshEnabled: boolean;
  disabled: boolean;
  onRefreshNow: () => void;
  onToggleAutoRefresh: () => void;
}

export function RefreshControl({
  display,
  autoRefreshEnabled,
  disabled,
  onRefreshNow,
  onToggleAutoRefresh,
}: RefreshControlProps) {
  const toggleLabel = autoRefreshEnabled
    ? 'Pause auto-refresh'
    : 'Resume auto-refresh';

  return (
    <div
      className={`refresh-pill refresh-${display.phase}`}
      role="group"
      aria-label="Board refresh and auto-update"
    >
      <div className="refresh-pill-row">
        <button
          type="button"
          className="refresh-trigger-btn"
          onClick={onRefreshNow}
          disabled={disabled}
          title={display.tooltip}
          aria-label={display.actionLabel}
        >
          {display.phase === 'syncing' ? (
            <RefreshCw size={12} className="spin" />
          ) : display.phase === 'error' || display.phase === 'offline' ? (
            <AlertTriangle size={12} />
          ) : (
            <>
              {display.phase === 'active' && (
                <span className="refresh-dot" aria-hidden="true" />
              )}
              <RefreshCw size={12} />
            </>
          )}
          <span className="refresh-label">{display.label}</span>
          {display.detail && (
            <span className="refresh-detail">{display.detail}</span>
          )}
        </button>
        <button
          type="button"
          className="refresh-toggle-btn"
          onClick={onToggleAutoRefresh}
          title={toggleLabel}
          aria-label={toggleLabel}
          aria-pressed={!autoRefreshEnabled}
        >
          {autoRefreshEnabled ? <Pause size={10} /> : <Play size={10} />}
        </button>
      </div>
      <span className="refresh-progress-track" aria-hidden="true">
        <span
          className="refresh-progress-fill"
          style={{ width: `${display.progressPct}%` }}
        />
      </span>
    </div>
  );
}
