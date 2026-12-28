import { AlertTriangle, BotOff, CheckCircle2, Play, RefreshCw, X } from 'lucide-react';
import type { PickupDisplayState } from '../pickup-state';
import type { RefreshDisplayState } from '../refresh-state';
import type { SyncStatus } from '../../shared/types';

interface StatusBannersProps {
  pickupDisplay: PickupDisplayState;
  togglingPickup: boolean;
  onResumePickup: () => void;
  refreshDisplay: RefreshDisplayState;
  syncing: boolean;
  syncStatus: SyncStatus | null;
  onRetrySync: () => void;
  cardActionError: string | null;
  onDismissCardActionError: () => void;
  recentSyncNotice: string | null;
  onDismissSyncNotice: () => void;
}

export function StatusBanners({
  pickupDisplay,
  togglingPickup,
  onResumePickup,
  refreshDisplay,
  syncing,
  syncStatus,
  onRetrySync,
  cardActionError,
  onDismissCardActionError,
  recentSyncNotice,
  onDismissSyncNotice,
}: StatusBannersProps) {
  const isSyncBusy = syncing || Boolean(syncStatus?.inFlight);

  return (
    <>
      {pickupDisplay.paused && pickupDisplay.bannerText && (
        <div className="sync-banner sync-banner-warning" role="status">
          <div className="sync-banner-text">
            <BotOff size={15} />
            <span>
              <strong>LLM auto-pickup paused:</strong> {pickupDisplay.bannerText}
            </span>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-warning"
            onClick={onResumePickup}
            disabled={togglingPickup}
          >
            <Play size={13} />
            Resume Pickup
          </button>
        </div>
      )}

      {refreshDisplay.errorSummary && (
        <div className="sync-banner sync-banner-error" role="alert">
          <div className="sync-banner-text">
            <AlertTriangle size={15} />
            <span>
              <strong>PR auto-sync error:</strong> {refreshDisplay.errorSummary}
            </span>
          </div>
          <button type="button" className="btn btn-sm" onClick={onRetrySync} disabled={isSyncBusy}>
            <RefreshCw size={13} className={isSyncBusy ? 'spin' : ''} />
            Retry Sync
          </button>
        </div>
      )}

      {cardActionError && (
        <div className="sync-banner sync-banner-error" role="alert">
          <div className="sync-banner-text">
            <AlertTriangle size={15} />
            <span>
              <strong>Resolve conflict failed:</strong> {cardActionError}
            </span>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={onDismissCardActionError}
            aria-label="Dismiss resolve conflict error"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {recentSyncNotice && (
        <div className="sync-banner sync-banner-success" role="status">
          <div className="sync-banner-text">
            <CheckCircle2 size={15} />
            <span>{recentSyncNotice}</span>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={onDismissSyncNotice}
            aria-label="Dismiss sync notice"
          >
            <X size={13} />
          </button>
        </div>
      )}
    </>
  );
}
