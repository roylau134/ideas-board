import { useEffect, useState } from 'react';

import { findCardByRef, parseCardRefFromLocation } from '../shared/card-key';
import { filterCardsByRepo, getNormalizedRepos } from '../shared/repos';
import { COLUMNS, normalizeMaxConcurrentCards } from '../shared/types';

import { BoardColumn } from './components/BoardColumn';
import { BoardHeader } from './components/BoardHeader';
import { CardModal } from './components/CardModal';
import { NewCardModal } from './components/NewCardModal';
import { SettingsModal } from './components/SettingsModal';
import { StatusBanners } from './components/StatusBanners';
import { useBoardSync } from './hooks/useBoardSync';
import { useLocalModels } from './hooks/useLocalModels';

export default function App() {
  const {
    state,
    connected,
    autoRefreshEnabled,
    setAutoRefreshEnabled,
    nowMs,
    syncStatus,
    syncing,
    togglingPickup,
    togglingPlanApproval,
    recentSyncNotice,
    setRecentSyncNotice,
    resolvingCardIds,
    cardActionError,
    setCardActionError,
    refreshDisplay,
    pickupDisplay,
    applyCardUpdate,
    applyConfigUpdate,
    applyLocalModelsUpdate,
    applySyncStatus,
    syncNow,
    toggleAutoPickup,
    togglePlanApproval,
    moveCard,
    stopAgent,
    resolveConflictFromCard,
  } = useBoardSync();

  const {
    scanningModels,
    updatingModel,
    modelActionError,
    scanModels,
    selectModel,
  } = useLocalModels({
    onConfigUpdated: applyConfigUpdate,
    onLocalModelsUpdated: applyLocalModelsUpdate,
  });

  const [selectedCardRef, setSelectedCardRef] = useState<string | null>(() =>
    typeof window !== 'undefined'
      ? parseCardRefFromLocation(window.location)
      : null,
  );
  const [showSettings, setShowSettings] = useState(false);
  const [showNewCard, setShowNewCard] = useState(false);
  const [draggedCardId, setDraggedCardId] = useState<string | null>(null);
  const [selectedRepoFilter, setSelectedRepoFilter] = useState<string>('all');

  const { repos, defaultRepoId } = getNormalizedRepos(state.config);
  const activeRepoFilter =
    selectedRepoFilter !== 'all' &&
    repos.some((r) => r.id === selectedRepoFilter)
      ? selectedRepoFilter
      : 'all';
  const visibleCards = filterCardsByRepo(
    state.cards,
    activeRepoFilter,
    state.config,
  );

  useEffect(() => {
    const onPopState = () => {
      setSelectedCardRef(parseCardRefFromLocation(window.location));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const selectedCard = findCardByRef(state.cards, selectedCardRef) ?? null;

  function handleSelectCard(cardId: string) {
    const card = findCardByRef(state.cards, cardId);
    const ref = card?.key ?? cardId;
    setSelectedCardRef(ref);
    const nextUrl = `/?card=${encodeURIComponent(ref)}`;
    if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
      window.history.pushState({ cardRef: ref }, '', nextUrl);
    }
  }

  function handleCloseCard() {
    setSelectedCardRef(null);
    if (window.location.pathname !== '/' || window.location.search) {
      window.history.pushState({}, '', '/');
    }
  }
  const runningCount = state.cards.filter(
    (c) => c.agentStatus === 'running',
  ).length;
  const maxConcurrentCards = normalizeMaxConcurrentCards(
    state.config.maxConcurrentCards,
  );

  return (
    <div className="app">
      <BoardHeader
        connected={connected}
        repoPath={state.config.repoPath}
        repos={repos}
        selectedRepoFilter={activeRepoFilter}
        onSelectRepoFilter={setSelectedRepoFilter}
        agentModel={state.config.agentModel}
        localModels={state.localModels}
        scanningModels={scanningModels}
        updatingModel={updatingModel}
        modelActionError={modelActionError}
        onSelectModel={(modelId) => void selectModel(modelId)}
        onScanModels={() => void scanModels()}
        autoRefreshEnabled={autoRefreshEnabled}
        onToggleAutoRefresh={() => setAutoRefreshEnabled((prev) => !prev)}
        refreshDisplay={refreshDisplay}
        pickupDisplay={pickupDisplay}
        togglingPickup={togglingPickup}
        onTogglePickup={(nextPaused) => void toggleAutoPickup(nextPaused)}
        syncing={syncing}
        syncStatus={syncStatus}
        onSyncNow={() => void syncNow()}
        onOpenSettings={() => setShowSettings(true)}
        onOpenNewCard={() => setShowNewCard(true)}
      />

      <StatusBanners
        pickupDisplay={pickupDisplay}
        togglingPickup={togglingPickup}
        onResumePickup={() => void toggleAutoPickup(false)}
        refreshDisplay={refreshDisplay}
        syncing={syncing}
        syncStatus={syncStatus}
        onRetrySync={() => void syncNow()}
        cardActionError={cardActionError}
        onDismissCardActionError={() => setCardActionError(null)}
        recentSyncNotice={recentSyncNotice}
        onDismissSyncNotice={() => setRecentSyncNotice(null)}
      />

      <main className="board">
        {COLUMNS.map((col) => (
          <BoardColumn
            key={col.id}
            column={col}
            cards={visibleCards.filter((c) => c.column === col.id)}
            config={state.config}
            showRepoBadge={repos.length > 1}
            runningCount={runningCount}
            maxConcurrentCards={maxConcurrentCards}
            nowMs={nowMs}
            pickupDisplay={pickupDisplay}
            togglingPickup={togglingPickup}
            onTogglePickup={(nextPaused) => void toggleAutoPickup(nextPaused)}
            requirePlanApproval={Boolean(state.config.requirePlanApproval)}
            togglingPlanApproval={togglingPlanApproval}
            onTogglePlanApproval={(nextValue) =>
              void togglePlanApproval(nextValue)
            }
            syncing={syncing}
            syncStatus={syncStatus}
            onSyncNow={() => void syncNow()}
            resolvingCardIds={resolvingCardIds}
            onDragStartCard={setDraggedCardId}
            onDropCard={(columnId) => {
              if (draggedCardId) {
                void moveCard(draggedCardId, columnId);
                setDraggedCardId(null);
              }
            }}
            onSelectCard={handleSelectCard}
            onResolveConflictCard={(cardId) =>
              void resolveConflictFromCard(cardId)
            }
            onStopAgentCard={(cardId) => void stopAgent(cardId)}
          />
        ))}
      </main>

      {showNewCard && (
        <NewCardModal
          repos={repos}
          initialRepoId={
            activeRepoFilter !== 'all' ? activeRepoFilter : defaultRepoId
          }
          onClose={() => setShowNewCard(false)}
        />
      )}

      {showSettings && (
        <SettingsModal
          config={state.config}
          localModels={state.localModels}
          scanningModels={scanningModels}
          modelActionError={modelActionError}
          onScanModels={scanModels}
          onConfigSaved={applyConfigUpdate}
          onClose={() => setShowSettings(false)}
        />
      )}

      {selectedCard && (
        <CardModal
          key={selectedCard.id}
          card={selectedCard}
          repos={repos}
          defaultRepoId={defaultRepoId}
          onCardUpdated={applyCardUpdate}
          onSyncStatusUpdated={applySyncStatus}
          onClose={handleCloseCard}
        />
      )}
    </div>
  );
}
