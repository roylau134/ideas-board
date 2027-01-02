import http from 'node:http';
import path from 'node:path';

import { AUTO_REFRESH_INTERVAL_MS } from '../shared/types.js';

import {
  detachAllActiveAgents,
  recoverAgentsOnStartup,
  runAgentForCard,
  setOnCardReadyForReview,
  stopAgentForCard,
} from './agent/agent.js';
import { createRequestHandler } from './http/routes.js';
import { attachWebSocketServer } from './http/websocket.js';
import { scanAndStoreLocalModels } from './models/models.js';
import {
  createPrConflictGuard,
  createSyncScheduler,
  syncTracker,
} from './pr-sync/pr-sync.js';
import { store } from './store.js';

const PORT = Number(process.env.PORT ?? 4173);
const DIST_DIR = path.join(process.cwd(), 'dist');

const getBoardStatePayload = () => {
  return {
    ...store.getState(),
    syncStatus: syncTracker.getStatus(store),
  };
};

const syncOptions = {
  store,
  onBeforeMarkDone: (id: string) => {
    stopAgentForCard(id, { reason: 'Agent stopped because PR was merged.' });
  },
};

const syncIntervalMs =
  process.env.IDEAS_BOARD_SYNC_INTERVAL_MS !== undefined
    ? Number(process.env.IDEAS_BOARD_SYNC_INTERVAL_MS)
    : AUTO_REFRESH_INTERVAL_MS;

const autoScanModels =
  process.env.IDEAS_BOARD_AUTO_SCAN_MODELS !== undefined
    ? process.env.IDEAS_BOARD_AUTO_SCAN_MODELS !== '0' &&
      process.env.IDEAS_BOARD_AUTO_SCAN_MODELS !== 'false'
    : Number.isFinite(syncIntervalMs) && syncIntervalMs > 0;

const prConflictGuard = createPrConflictGuard({
  store,
  runSync: (cardId) => syncTracker.runSync({ ...syncOptions, cardId }),
  triggerResolveConflict: (cardId) =>
    runAgentForCard(cardId, { mode: 'resolve_conflict' }),
});

setOnCardReadyForReview((cardId) => {
  if (Number.isFinite(syncIntervalMs) && syncIntervalMs > 0) {
    void prConflictGuard.handleCardReadyForReview(cardId);
  }
});

const server = http.createServer(
  createRequestHandler({
    distDir: DIST_DIR,
    syncIntervalMs,
    syncOptions,
    getBoardStatePayload,
  }),
);

const wss = attachWebSocketServer(server, getBoardStatePayload);

const recovery = recoverAgentsOnStartup();
if (recovery.reattached.length > 0) {
  console.log(
    `Reattached to ${recovery.reattached.length} running agent(s) after server restart: ${recovery.reattached.join(', ')}`,
  );
}
if (recovery.finalized.length > 0) {
  console.log(
    `Finalized ${recovery.finalized.length} agent(s) that finished during server restart: ${recovery.finalized.join(', ')}`,
  );
}

const syncScheduler = createSyncScheduler({
  intervalMs: syncIntervalMs,
  tracker: syncTracker,
  syncOptions,
});
server.on('close', () => syncScheduler.stop());

let shuttingDown = false;
const handleGracefulShutdown = () => {
  if (shuttingDown) return;
  shuttingDown = true;
  syncScheduler.stop();
  detachAllActiveAgents();
  wss.clients.forEach((client) => {
    try {
      client.terminate();
    } catch {
      // ignore
    }
  });
  wss.close();
  server.close(() => {
    process.exit(0);
  });
  server.closeAllConnections?.();
  setTimeout(() => process.exit(0), 500).unref();
};

process.on('SIGTERM', handleGracefulShutdown);
process.on('SIGINT', handleGracefulShutdown);

server.listen(PORT, '127.0.0.1', () => {
  console.log(`IDEAS.md board running at http://127.0.0.1:${PORT}`);
  if (autoScanModels && !store.getState().localModels?.scannedAt) {
    void scanAndStoreLocalModels().catch((err) => {
      console.error('Background local model scan failed:', err);
    });
  }
});
