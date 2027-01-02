import { Box, Stack, Strong, Text } from 'braid-design-system';
import { Play, RefreshCw, X } from 'lucide-react';

import { useBoard } from '../../context/BoardContext/BoardContext';
import { cx } from '../../styles/cx';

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
      <Stack space="xsmall">
        {pickupDisplay.paused && Boolean(pickupDisplay.bannerText) && (
          <Box
            className={[styles.syncBanner, styles.syncBannerTone.caution]}
            data-testid="sync-banner-warning"
            role="status"
          >
            <Text size="small">
              <Strong>LLM auto-pickup paused:</Strong>{' '}
              {pickupDisplay.bannerText}
            </Text>
            <Box
              component="button"
              type="button"
              className={cx(baseStyles.btn, styles.syncBannerBtn)}
              onClick={() => void toggleAutoPickup(false)}
              disabled={togglingPickup}
            >
              <Play size={13} />
              Resume Pickup
            </Box>
          </Box>
        )}

        {Boolean(refreshDisplay.errorSummary) && (
          <Box
            className={[styles.syncBanner, styles.syncBannerTone.critical]}
            data-testid="sync-banner-error"
            role="alert"
          >
            <Text size="small">
              <Strong>PR auto-sync error:</Strong> {refreshDisplay.errorSummary}
            </Text>
            <Box
              component="button"
              type="button"
              className={cx(baseStyles.btn, styles.syncBannerBtn)}
              onClick={() => void syncNow()}
              disabled={isSyncBusy}
            >
              <RefreshCw
                size={13}
                className={isSyncBusy ? baseStyles.spin : undefined}
              />
              Retry Sync
            </Box>
          </Box>
        )}

        {Boolean(cardActionError) && (
          <Box
            className={[styles.syncBanner, styles.syncBannerTone.critical]}
            data-testid="sync-banner-error"
            role="alert"
          >
            <Text size="small">
              <Strong>Resolve conflict failed:</Strong> {cardActionError}
            </Text>
            <Box
              component="button"
              type="button"
              className={styles.syncBannerDismiss}
              aria-label="Dismiss resolve conflict error"
              onClick={() => setCardActionError(null)}
            >
              <X size={14} />
            </Box>
          </Box>
        )}

        {Boolean(recentSyncNotice) && (
          <Box
            className={[styles.syncBanner, styles.syncBannerTone.positive]}
            data-testid="sync-banner-success"
            role="status"
          >
            <Text size="small">{recentSyncNotice}</Text>
            <Box
              component="button"
              type="button"
              className={styles.syncBannerDismiss}
              aria-label="Dismiss sync notice"
              onClick={() => setRecentSyncNotice(null)}
            >
              <X size={14} />
            </Box>
          </Box>
        )}
      </Stack>
    </Box>
  );
}
