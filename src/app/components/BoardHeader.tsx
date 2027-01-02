import { Badge, Box, Button, Heading, Inline, Text } from 'braid-design-system';
import { BotOff, FolderGit2, Play, Plus, Settings } from 'lucide-react';
import { useBoardState } from '../context/BoardStateContext';
import { useBoardUi } from '../context/BoardUiContext';
import { ModelSelector } from './ModelSelector';
import { RefreshControl } from './RefreshControl';

export function BoardHeader() {
  const {
    state,
    connected,
    autoRefreshEnabled,
    setAutoRefreshEnabled,
    refreshDisplay,
    pickupDisplay,
    togglingPickup,
    toggleAutoPickup,
    syncing,
    syncStatus,
    syncNow,
  } = useBoardState();
  const { openSettings, openNewCard } = useBoardUi();

  const repoPath = state.config.repoPath;
  const isSyncBusy = syncing || Boolean(syncStatus?.inFlight);

  return (
    <Box
      component="header"
      background="surface"
      paddingX="medium"
      paddingY="small"
      className="header"
    >
      <div className="header-left">
        <Heading level="4" component="h1">
          Ideas Board
        </Heading>
        <span className={`badge ${connected ? '' : 'offline'}`}>
          <Badge tone={connected ? 'positive' : 'critical'} weight="strong">
            {connected ? 'Live' : 'Disconnected'}
          </Badge>
        </span>
        <button
          type="button"
          className="repo-pill"
          onClick={openSettings}
          title={repoPath || 'Set local repo path...'}
        >
          <FolderGit2 size={15} />
          <span className="repo-pill-text">
            <Text size="xsmall" tone="secondary">
              {repoPath || 'Set local repo path...'}
            </Text>
          </span>
        </button>
        <ModelSelector />
      </div>

      <div className="header-actions">
        <Inline space="xsmall" alignY="center">
          <button
            type="button"
            className={`btn ${pickupDisplay.paused ? 'btn-warning' : ''}`}
            onClick={() => void toggleAutoPickup(!pickupDisplay.paused)}
            disabled={togglingPickup}
            title={pickupDisplay.headerButtonTitle}
            aria-pressed={pickupDisplay.paused}
          >
            {pickupDisplay.paused ? <Play size={15} /> : <BotOff size={15} />}
            <Text size="small" weight="medium">
              {pickupDisplay.headerButtonLabel}
            </Text>
          </button>
          <RefreshControl
            display={refreshDisplay}
            autoRefreshEnabled={autoRefreshEnabled}
            disabled={isSyncBusy}
            onRefreshNow={() => void syncNow()}
            onToggleAutoRefresh={() => setAutoRefreshEnabled((prev) => !prev)}
          />
          <Button size="small" variant="soft" onClick={openSettings}>
            <span className="braid-btn-inner">
              <Settings size={14} />
              Repo Settings
            </span>
          </Button>
          <Button size="small" variant="solid" onClick={openNewCard}>
            <span className="braid-btn-inner">
              <Plus size={14} />
              New Card
            </span>
          </Button>
        </Inline>
      </div>
    </Box>
  );
}
