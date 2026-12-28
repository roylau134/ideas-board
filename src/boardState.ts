import type { BoardState, Card } from './types';

function isNewerOrEqual(candidate: Card, existing: Card): boolean {
  const candidateTime = Date.parse(candidate.updatedAt);
  const existingTime = Date.parse(existing.updatedAt);
  if (Number.isNaN(candidateTime) || Number.isNaN(existingTime)) {
    return true;
  }
  return candidateTime >= existingTime;
}

export function upsertCard(state: BoardState, card: Card): BoardState {
  const index = state.cards.findIndex((c) => c.id === card.id);
  if (index === -1) {
    return {
      ...state,
      cards: [card, ...state.cards],
    };
  }

  const existing = state.cards[index];
  if (!isNewerOrEqual(card, existing)) {
    return state;
  }

  const cards = [...state.cards];
  cards[index] = card;
  return {
    ...state,
    cards,
  };
}

export function mergeInitialBoardState(current: BoardState, incoming: BoardState): BoardState {
  if (current.cards.length === 0) {
    return incoming;
  }

  let merged = incoming;
  for (let i = current.cards.length - 1; i >= 0; i -= 1) {
    merged = upsertCard(merged, current.cards[i]);
  }
  return merged;
}

export interface WebSocketLike {
  onopen: ((ev: unknown) => void) | null;
  onclose: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: string }) => void) | null;
  close: () => void;
}

export interface ConnectBoardSocketOptions {
  url: string;
  onState: (state: BoardState) => void;
  onStatusChange: (connected: boolean) => void;
  createSocket?: (url: string) => WebSocketLike;
  reconnectDelayMs?: number;
}

export function connectBoardSocket({
  url,
  onState,
  onStatusChange,
  createSocket = (targetUrl) => new WebSocket(targetUrl) as unknown as WebSocketLike,
  reconnectDelayMs = 1000,
}: ConnectBoardSocketOptions): () => void {
  let disposed = false;
  let socket: WebSocketLike | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  const scheduleReconnect = () => {
    if (disposed || reconnectTimer !== null) return;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, reconnectDelayMs);
  };

  const connect = () => {
    if (disposed) return;
    const ws = createSocket(url);
    socket = ws;

    ws.onopen = () => {
      if (disposed || socket !== ws) return;
      onStatusChange(true);
    };

    ws.onmessage = (ev) => {
      if (disposed || socket !== ws) return;
      try {
        const msg = JSON.parse(ev.data) as { type?: string; data?: BoardState };
        if (msg.type === 'state' && msg.data) {
          onState(msg.data);
        }
      } catch {
        // Ignore malformed messages from the socket.
      }
    };

    ws.onclose = () => {
      if (disposed || socket !== ws) return;
      socket = null;
      onStatusChange(false);
      scheduleReconnect();
    };
  };

  connect();

  return () => {
    disposed = true;
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    const active = socket;
    socket = null;
    active?.close();
  };
}
