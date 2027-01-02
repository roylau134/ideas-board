import type http from 'node:http';

import { WebSocketServer } from 'ws';

import { syncTracker } from '../pr-sync/pr-sync.js';
import { store } from '../store.js';

export function attachWebSocketServer(
  server: http.Server,
  getBoardStatePayload: () => Record<string, unknown>,
): WebSocketServer {
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    ws.send(JSON.stringify({ type: 'state', data: getBoardStatePayload() }));
  });

  store.subscribe(() => {
    const payload = JSON.stringify({
      type: 'state',
      data: getBoardStatePayload(),
    });
    for (const client of wss.clients) {
      if (client.readyState === 1) {
        client.send(payload);
      }
    }
  });

  syncTracker.subscribe((syncStatus) => {
    const payload = JSON.stringify({ type: 'sync', data: syncStatus });
    for (const client of wss.clients) {
      if (client.readyState === 1) {
        client.send(payload);
      }
    }
  });

  return wss;
}
