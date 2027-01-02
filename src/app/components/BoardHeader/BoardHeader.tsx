import { Badge, Box, Button, Heading, Inline, Text } from 'braid-design-system';
import { BotOff, FolderGit2, Play, Plus, Settings } from 'lucide-react';

import { resolveRepoColorMap } from '../../../shared/repo-color/repo-color';
import { useBoard } from '../../context/BoardContext/BoardContext';
import { useModals } from '../../context/ModalContext/ModalContext';
import { cx } from '../../styles/cx';
import { ModelSelector } from '../ModelSelector/ModelSelector';
import { RefreshControl } from '../RefreshControl/RefreshControl';

import * as baseStyles from '../../styles/base.css';
import * as headerStyles from './BoardHeader.css';

export function BoardHeader() {
  const {
    state,
    connected,
    repos,
    selectedRepoFilter,
    setSelectedRepoFilter,
    autoRefreshEnabled,
    setAutoRefreshEnabled,
    refreshDisplay,
    pickupDisplay,
    togglingPickup,
    toggleAutoPickup,
    syncing,
    syncStatus,
    syncNow,
  } = useBoard();
  const { openSettings, openNewCard } = useModals();

  const repoPath = state.config.repoPath;
  const isSyncBusy = syncing || Boolean(syncStatus?.inFlight);
  const activeRepoColor =
    repos.length > 1 && selectedRepoFilter !== 'all'
      ? resolveRepoColorMap(repos).get(selectedRepoFilter)
      : undefined;

  return (
    <Box
      component="header"
      background="surface"
      paddingX="medium"
      paddingY="small"
      className={headerStyles.header}
      data-testid="board-header"
    >
      <div className={headerStyles.headerLeft} data-testid="header-left">
        <Heading level="4" component="h1">
          Ideas Board
        </Heading>
        <span
          className={headerStyles.badge}
          data-testid="connection-badge"
          data-connected={String(connected)}
        >
          <Badge tone={connected ? 'positive' : 'critical'} weight="strong">
            {connected ? 'Live' : 'Disconnected'}
          </Badge>
        </span>
        {repos.length > 1 ? (
          <div
            className={headerStyles.repoFilter}
            title="Filter board by repository"
          >
            {activeRepoColor && (
              <span
                className={headerStyles.repoFilterColorDot}
                data-repo-color={activeRepoColor.id}
                style={{ backgroundColor: activeRepoColor.accent }}
                aria-hidden="true"
              />
            )}
            <FolderGit2 size={15} className={headerStyles.repoFilterIcon} />
            <select
              className={headerStyles.repoFilterSelect}
              aria-label="Filter by repository"
              value={selectedRepoFilter}
              onChange={(e) => setSelectedRepoFilter(e.target.value)}
            >
              <option value="all" className={headerStyles.repoFilterOption}>
                All Repos ({repos.length})
              </option>
              {repos.map((repo) => (
                <option
                  key={repo.id}
                  value={repo.id}
                  className={headerStyles.repoFilterOption}
                >
                  {repo.name}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <button
            type="button"
            className={headerStyles.repoPill}
            data-testid="repo-pill"
            onClick={openSettings}
            title={repoPath || 'Set local repo path...'}
          >
            <FolderGit2 size={15} className={headerStyles.repoPillIcon} />
            <span className={headerStyles.repoPillText}>
              <Text size="xsmall" tone="secondary">
                {repoPath || 'Set local repo path...'}
              </Text>
            </span>
          </button>
        )}
        <ModelSelector />
      </div>

      <div className={headerStyles.headerActions} data-testid="header-actions">
        <Inline space="xsmall" alignY="center">
          <button
            type="button"
            className={cx(
              baseStyles.btn,
              headerStyles.headerActionBtn,
              pickupDisplay.paused && baseStyles.btnWarning,
            )}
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
            <span className={baseStyles.braidBtnInner}>
              <Settings size={14} />
              Repo Settings
            </span>
          </Button>
          <Button size="small" variant="solid" onClick={openNewCard}>
            <span className={baseStyles.braidBtnInner}>
              <Plus size={14} />
              New Card
            </span>
          </Button>
        </Inline>
      </div>
    </Box>
  );
}
