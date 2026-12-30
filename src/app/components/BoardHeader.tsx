import { BotOff, FolderGit2, Play, Plus, Settings } from 'lucide-react';
import type { PickupDisplayState } from '../pickup-state';
import type { RefreshDisplayState } from '../refresh-state';
import type { SyncStatus } from '../../shared/types';
import { RefreshControl } from './RefreshControl';

interface BoardHeaderProps {
  connected: boolean;
  repoPath: string;
  autoRefreshEnabled: boolean;
  onToggleAutoRefresh: () => void;
  refreshDisplay: RefreshDisplayState;
  pickupDisplay: PickupDisplayState;
  togglingPickup: boolean;
  onTogglePickup: (nextPaused: boolean) => void;
  syncing: boolean;
  syncStatus: SyncStatus | null;
  onSyncNow: () => void;
  onOpenSettings: () => void;
  onOpenNewCard: () => void;
}

export function BoardHeader({
  connected,
  repoPath,
  autoRefreshEnabled,
  onToggleAutoRefresh,
  refreshDisplay,
  pickupDisplay,
  togglingPickup,
  onTogglePickup,
  syncing,
  syncStatus,
  onSyncNow,
  onOpenSettings,
  onOpenNewCard,
}: BoardHeaderProps) {
  const isSyncBusy = syncing || Boolean(syncStatus?.inFlight);

  return (
    <header className="header">
      <div className="header-left">
        <h1 className="header-title">Ideas Board</h1>
        <span className={`badge ${connected ? '' : 'offline'}`}>
          {connected ? 'Live' : 'Disconnected'}
        </span>
        <button className="repo-pill" onClick={onOpenSettings}>
          <FolderGit2 size={15} />
          <span>{repoPath || 'Set local repo path...'}</span>
        </button>
      </div>

      <div className="header-actions">
        <button
          type="button"
          className={`btn ${pickupDisplay.paused ? 'btn-warning' : ''}`}
          onClick={() => onTogglePickup(!pickupDisplay.paused)}
          disabled={togglingPickup}
          title={pickupDisplay.headerButtonTitle}
          aria-pressed={pickupDisplay.paused}
        >
          {pickupDisplay.paused ? <Play size={15} /> : <BotOff size={15} />}
          {pickupDisplay.headerButtonLabel}
        </button>
        <RefreshControl
          display={refreshDisplay}
          autoRefreshEnabled={autoRefreshEnabled}
          disabled={isSyncBusy}
          onRefreshNow={onSyncNow}
          onToggleAutoRefresh={onToggleAutoRefresh}
        />
        <button className="btn" onClick={onOpenSettings}>
          <Settings size={15} />
          Repo Settings
        </button>
        <button className="btn btn-primary" onClick={onOpenNewCard}>
          <Plus size={15} />
          New Card
        </button>
      </div>
    </header>
  );
}
