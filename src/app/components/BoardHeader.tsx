import { Badge, Box, Button, Heading, Inline, Text } from 'braid-design-system';
import { BotOff, FolderGit2, Play, Plus, Settings } from 'lucide-react';

import type {
  LocalModelsState,
  RepoEntry,
  SyncStatus,
} from '../../shared/types';
import type { PickupDisplayState } from '../pickup-state';
import type { RefreshDisplayState } from '../refresh-state';

import { ModelSelector } from './ModelSelector';
import { RefreshControl } from './RefreshControl';

interface BoardHeaderProps {
  connected: boolean;
  repoPath: string;
  repos: RepoEntry[];
  selectedRepoFilter: string;
  onSelectRepoFilter: (repoId: string) => void;
  agentModel?: string;
  localModels?: LocalModelsState;
  scanningModels: boolean;
  updatingModel: boolean;
  modelActionError?: string | null;
  onSelectModel: (modelId: string) => void;
  onScanModels: () => void;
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
  repos,
  selectedRepoFilter,
  onSelectRepoFilter,
  agentModel,
  localModels,
  scanningModels,
  updatingModel,
  modelActionError,
  onSelectModel,
  onScanModels,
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
        {repos.length > 1 ? (
          <div className="repo-filter" title="Filter board by repository">
            <FolderGit2 size={15} className="repo-filter-icon" />
            <select
              className="repo-filter-select"
              aria-label="Filter by repository"
              value={selectedRepoFilter}
              onChange={(e) => onSelectRepoFilter(e.target.value)}
            >
              <option value="all">All Repos ({repos.length})</option>
              {repos.map((repo) => (
                <option key={repo.id} value={repo.id}>
                  {repo.name}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <button
            type="button"
            className="repo-pill"
            onClick={onOpenSettings}
            title={repoPath || 'Set local repo path...'}
          >
            <FolderGit2 size={15} />
            <span className="repo-pill-text">
              <Text size="xsmall" tone="secondary">
                {repoPath || 'Set local repo path...'}
              </Text>
            </span>
          </button>
        )}
        <ModelSelector
          selectedModel={agentModel}
          localModels={localModels}
          scanningModels={scanningModels}
          updatingModel={updatingModel}
          modelActionError={modelActionError}
          onSelectModel={onSelectModel}
          onScanModels={onScanModels}
        />
      </div>

      <div className="header-actions">
        <Inline space="xsmall" alignY="center">
          <button
            type="button"
            className={`btn ${pickupDisplay.paused ? 'btn-warning' : ''}`}
            onClick={() => onTogglePickup(!pickupDisplay.paused)}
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
            onRefreshNow={onSyncNow}
            onToggleAutoRefresh={onToggleAutoRefresh}
          />
          <Button size="small" variant="soft" onClick={onOpenSettings}>
            <span className="braid-btn-inner">
              <Settings size={14} />
              Repo Settings
            </span>
          </Button>
          <Button size="small" variant="solid" onClick={onOpenNewCard}>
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
