import { useEffect } from 'react';

import type { BoardState, SyncStatus } from '../../shared/types';

const WS_RECONNECT_MAX_DELAY_MS = 5000;

interface UseBoardWebSocketOptions {
  onConnectionChange: (connected: boolean) => void;
  onStateMessage: (state: BoardState) => void;
  onSyncMessage: (syncStatus: SyncStatus) => void;
}

export const useBoardWebSocket = ({
  onConnectionChange,
  onStateMessage,
  onSyncMessage,
}: UseBoardWebSocketOptions): void => {
  useEffect(() => {
    let disposed = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | undefined;
    let reconnectDelayMs = 500;

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const connectWs = () => {
      if (disposed) return;
      ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      ws.onopen = () => {
        if (!disposed) {
          reconnectDelayMs = 500;
          onConnectionChange(true);
        }
      };
      ws.onclose = () => {
        if (disposed) return;
        onConnectionChange(false);
        const delay = reconnectDelayMs;
        reconnectDelayMs = Math.min(
          WS_RECONNECT_MAX_DELAY_MS,
          reconnectDelayMs * 2,
        );
        reconnectTimer = window.setTimeout(connectWs, delay);
      };
      ws.onmessage = (ev) => {
        if (disposed) return;
        const msg = JSON.parse(ev.data) as
          | { type: 'state'; data: BoardState }
          | { type: 'sync'; data: SyncStatus };
        if (msg.type === 'state') {
          onStateMessage(msg.data);
        } else if (msg.type === 'sync') {
          onSyncMessage(msg.data);
        }
      };
    };
    connectWs();

    return () => {
      disposed = true;
      if (reconnectTimer !== undefined) {
        window.clearTimeout(reconnectTimer);
      }
      ws?.close();
    };
  }, [onConnectionChange, onStateMessage, onSyncMessage]);
};
