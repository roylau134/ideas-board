import { Alert, Box, Button, Strong, Text } from 'braid-design-system';
import { Play, RefreshCw } from 'lucide-react';
import type { PickupDisplayState } from '../pickup-state';
import type { RefreshDisplayState } from '../refresh-state';
import type { SyncStatus } from '../../shared/types';
import * as baseStyles from '../styles/base.css';
import * as styles from './StatusBanners.css';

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

  const hasAnyBanner =
    (pickupDisplay.paused && Boolean(pickupDisplay.bannerText)) ||
    Boolean(refreshDisplay.errorSummary) ||
    Boolean(cardActionError) ||
    Boolean(recentSyncNotice);

  if (!hasAnyBanner) {
    return null;
  }

  return (
    <Box paddingX="medium" paddingTop="xsmall" className={styles.braidBanners}>
      {pickupDisplay.paused && pickupDisplay.bannerText && (
        <div className={styles.syncBannerWrap} data-testid="sync-banner-warning" role="status">
          <Alert tone="caution">
            <div className={styles.syncBannerRow}>
              <Text size="small">
                <Strong>LLM auto-pickup paused:</Strong> {pickupDisplay.bannerText}
              </Text>
              <Box flexShrink={0}>
                <Button
                  size="small"
                  variant="soft"
                  onClick={onResumePickup}
                  loading={togglingPickup}
                >
                  <span className={baseStyles.braidBtnInner}>
                    <Play size={13} />
                    Resume Pickup
                  </span>
                </Button>
              </Box>
            </div>
          </Alert>
        </div>
      )}

      {refreshDisplay.errorSummary && (
        <div className={styles.syncBannerWrap} data-testid="sync-banner-error" role="alert">
          <Alert tone="critical">
            <div className={styles.syncBannerRow}>
              <Text size="small">
                <Strong>PR auto-sync error:</Strong> {refreshDisplay.errorSummary}
              </Text>
              <Box flexShrink={0}>
                <Button size="small" variant="soft" onClick={onRetrySync} loading={isSyncBusy}>
                  <span className={baseStyles.braidBtnInner}>
                    <RefreshCw size={13} className={isSyncBusy ? baseStyles.spin : undefined} />
                    Retry Sync
                  </span>
                </Button>
              </Box>
            </div>
          </Alert>
        </div>
      )}

      {cardActionError && (
        <div className={styles.syncBannerWrap} data-testid="sync-banner-error" role="alert">
          <Alert
            tone="critical"
            closeLabel="Dismiss resolve conflict error"
            onClose={onDismissCardActionError}
          >
            <Text size="small">
              <Strong>Resolve conflict failed:</Strong> {cardActionError}
            </Text>
          </Alert>
        </div>
      )}

      {recentSyncNotice && (
        <div className={styles.syncBannerWrap} data-testid="sync-banner-success" role="status">
          <Alert
            tone="positive"
            closeLabel="Dismiss sync notice"
            onClose={onDismissSyncNotice}
          >
            <Text size="small">{recentSyncNotice}</Text>
          </Alert>
        </div>
      )}
    </Box>
  );
}
