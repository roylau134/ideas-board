import { Alert, Box, Button, Strong, Text } from 'braid-design-system';
import { Play, RefreshCw } from 'lucide-react';

import { useBoard } from '../../context/BoardContext/BoardContext';

import * as baseStyles from '../../styles/base.css';
import * as styles from './StatusBanners.css';

export function StatusBanners() {
  const {
    pickupDisplay,
    togglingPickup,
    toggleAutoPickup,
    refreshDisplay,
    syncing,
    syncStatus,
    syncNow,
    cardActionError,
    setCardActionError,
    recentSyncNotice,
    setRecentSyncNotice,
  } = useBoard();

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
    <Box paddingX="medium" paddingTop="xxsmall" className={styles.braidBanners}>
      {pickupDisplay.paused && pickupDisplay.bannerText && (
        <div
          className={styles.syncBannerWrap}
          data-testid="sync-banner-warning"
          role="status"
        >
          <Alert tone="caution">
            <div className={styles.syncBannerRow}>
              <Text size="small">
                <Strong>LLM auto-pickup paused:</Strong>{' '}
                {pickupDisplay.bannerText}
              </Text>
              <Box flexShrink={0}>
                <Button
                  size="small"
                  variant="soft"
                  onClick={() => void toggleAutoPickup(false)}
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
        <div
          className={styles.syncBannerWrap}
          data-testid="sync-banner-error"
          role="alert"
        >
          <Alert tone="critical">
            <div className={styles.syncBannerRow}>
              <Text size="small">
                <Strong>PR auto-sync error:</Strong>{' '}
                {refreshDisplay.errorSummary}
              </Text>
              <Box flexShrink={0}>
                <Button
                  size="small"
                  variant="soft"
                  onClick={() => void syncNow()}
                  loading={isSyncBusy}
                >
                  <span className={baseStyles.braidBtnInner}>
                    <RefreshCw
                      size={13}
                      className={isSyncBusy ? baseStyles.spin : undefined}
                    />
                    Retry Sync
                  </span>
                </Button>
              </Box>
            </div>
          </Alert>
        </div>
      )}

      {cardActionError && (
        <div
          className={styles.syncBannerWrap}
          data-testid="sync-banner-error"
          role="alert"
        >
          <Alert
            tone="critical"
            closeLabel="Dismiss resolve conflict error"
            onClose={() => setCardActionError(null)}
          >
            <Text size="small">
              <Strong>Resolve conflict failed:</Strong> {cardActionError}
            </Text>
          </Alert>
        </div>
      )}

      {recentSyncNotice && (
        <div
          className={styles.syncBannerWrap}
          data-testid="sync-banner-success"
          role="status"
        >
          <Alert
            tone="positive"
            closeLabel="Dismiss sync notice"
            onClose={() => setRecentSyncNotice(null)}
          >
            <Text size="small">{recentSyncNotice}</Text>
          </Alert>
        </div>
      )}
    </Box>
  );
}
