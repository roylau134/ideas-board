import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ExternalLink,
  FolderGit2,
  GitMerge,
  GitPullRequest,
  MessageSquare,
  Play,
  Plus,
  RefreshCw,
  Settings,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { formatLogTimestamp } from './date';
import { formatPrLabel, mergeBoardState, normalizePrUrl, resolveCardPrUrl } from './pr';
import {
  AUTO_REFRESH_INTERVAL_MS,
  BoardState,
  canResolveConflict,
  Card,
  COLUMNS,
  ColumnId,
  DEFAULT_NEW_CARD_COLUMN,
  RepoConfig,
} from './types';

export default function App() {
  const [state, setState] = useState<BoardState>({
    config: { repoPath: '', repoPrompt: '', agentCommand: 'agy', autoPickDelaySec: 5 },
    cards: [],
  });
  const [connected, setConnected] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showNewCard, setShowNewCard] = useState(false);
  const [draggedCardId, setDraggedCardId] = useState<string | null>(null);
  const stateVersionRef = useRef(0);

  const applyCardUpdate = useCallback((updated: Card) => {
    stateVersionRef.current += 1;
    setState((prev) => ({
      ...prev,
      cards: prev.cards.map((c) => (c.id === updated.id ? updated : c)),
    }));
    setLastUpdatedAt(new Date());
  }, []);

  const fetchState = useCallback(async () => {
    const requestVersion = stateVersionRef.current;
    try {
      const res = await fetch('/api/state');
      if (!res.ok) return;
      const data = (await res.json()) as BoardState;
      if (requestVersion !== stateVersionRef.current) return;
      setState((prev) => mergeBoardState(prev, data));
      setLastUpdatedAt(new Date());
    } catch (err) {
      console.error(err);
    }
  }, []);

  const syncNow = useCallback(async () => {
    setSyncing(true);
    try {
      const res = await fetch('/api/sync', { method: 'POST' });
      if (!res.ok) return;
      const payload = (await res.json()) as { state?: BoardState };
      if (payload.state) {
        stateVersionRef.current += 1;
        setState((prev) => mergeBoardState(prev, payload.state!));
      }
      setLastUpdatedAt(new Date());
    } catch (err) {
      console.error(err);
    } finally {
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    let disposed = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | undefined;

    void fetchState();

    const pollTimer = window.setInterval(() => {
      void fetchState();
    }, AUTO_REFRESH_INTERVAL_MS);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void fetchState();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const connectWs = () => {
      if (disposed) return;
      ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      ws.onopen = () => {
        if (!disposed) setConnected(true);
      };
      ws.onclose = () => {
        if (disposed) return;
        setConnected(false);
        reconnectTimer = window.setTimeout(connectWs, AUTO_REFRESH_INTERVAL_MS);
      };
      ws.onmessage = (ev) => {
        if (disposed) return;
        const msg = JSON.parse(ev.data) as { type: string; data: BoardState };
        if (msg.type === 'state') {
          stateVersionRef.current += 1;
          setState((prev) => mergeBoardState(prev, msg.data));
          setLastUpdatedAt(new Date());
        }
      };
    };
    connectWs();

    return () => {
      disposed = true;
      window.clearInterval(pollTimer);
      if (reconnectTimer !== undefined) {
        window.clearTimeout(reconnectTimer);
      }
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      ws?.close();
    };
  }, [fetchState]);

  const selectedCard = state.cards.find((c) => c.id === selectedCardId) ?? null;

  async function moveCard(cardId: string, column: ColumnId) {
    const res = await fetch(`/api/cards/${cardId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ column }),
    });
    if (res.ok) {
      const updated = (await res.json()) as Card;
      applyCardUpdate(updated);
    }
  }

  async function stopAgent(cardId: string) {
    await fetch(`/api/cards/${cardId}/stop`, { method: 'POST' });
  }

  return (
    <div className="app">
      <header className="header">
        <div className="header-left">
          <h1 className="header-title">Ideas Board</h1>
          <span className={`badge ${connected ? '' : 'offline'}`}>
            {connected ? 'Live' : 'Disconnected'}
          </span>
          <span
            className="refresh-indicator"
            title={`Auto-refreshes every ${AUTO_REFRESH_INTERVAL_MS / 1000}s`}
          >
            Auto {AUTO_REFRESH_INTERVAL_MS / 1000}s
            {lastUpdatedAt ? ` · ${lastUpdatedAt.toLocaleTimeString()}` : ''}
          </span>
          <button className="repo-pill" onClick={() => setShowSettings(true)}>
            <FolderGit2 size={15} />
            <span>{state.config.repoPath || 'Set local repo path...'}</span>
          </button>
        </div>

        <div className="header-actions">
          <button
            className="btn"
            onClick={() => void syncNow()}
            disabled={syncing}
            title="Refresh board and sync merged PRs"
          >
            <RefreshCw size={15} className={syncing ? 'spin' : ''} />
            Refresh
          </button>
          <button className="btn" onClick={() => setShowSettings(true)}>
            <Settings size={15} />
            Repo Settings
          </button>
          <button className="btn btn-primary" onClick={() => setShowNewCard(true)}>
            <Plus size={15} />
            New Card
          </button>
        </div>
      </header>

      <main className="board">
        {COLUMNS.map((col) => {
          const cards = state.cards.filter((c) => c.column === col.id);
          return (
            <section
              key={col.id}
              className="column"
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (draggedCardId) {
                  void moveCard(draggedCardId, col.id);
                  setDraggedCardId(null);
                }
              }}
            >
              <div className="column-header" title={col.description}>
                <span className="column-title">{col.title}</span>
                <span className="column-count">{cards.length}</span>
              </div>
              <div className="column-body">
                {cards.map((card) => {
                  const cardPrUrl = resolveCardPrUrl(card);
                  return (
                    <div
                      key={card.id}
                      className="card"
                      draggable
                      onDragStart={() => setDraggedCardId(card.id)}
                      onClick={() => setSelectedCardId(card.id)}
                    >
                      <div className="card-title">{card.title}</div>
                      {cardPrUrl && (
                        <a
                          className="card-pr-link"
                          href={cardPrUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={cardPrUrl}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <GitPullRequest size={12} />
                          <span>{formatPrLabel(cardPrUrl)}</span>
                          <ExternalLink size={11} />
                        </a>
                      )}
                      <div className="card-meta">
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <MessageSquare size={12} /> {card.comments.length}
                        </span>
                        <span className="card-status-group">
                          {card.agentStatus !== 'idle' && (
                            <span className={`status-pill status-${card.agentStatus}`}>
                              {card.agentStatus}
                            </span>
                          )}
                          {card.agentStatus === 'running' && (
                            <button
                              type="button"
                              className="card-stop-btn"
                              title="Kill running agent"
                              onClick={(e) => {
                                e.stopPropagation();
                                void stopAgent(card.id);
                              }}
                            >
                              <Square size={10} fill="currentColor" />
                              Kill
                            </button>
                          )}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </main>

      {showNewCard && (
        <NewCardModal onClose={() => setShowNewCard(false)} />
      )}

      {showSettings && (
        <SettingsModal
          config={state.config}
          onClose={() => setShowSettings(false)}
        />
      )}

      {selectedCard && (
        <CardModal
          card={selectedCard}
          onCardUpdated={applyCardUpdate}
          onClose={() => setSelectedCardId(null)}
        />
      )}
    </div>
  );
}

function NewCardModal({ onClose }: { onClose: () => void }) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [column, setColumn] = useState<ColumnId>(DEFAULT_NEW_CARD_COLUMN);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    await fetch('/api/cards', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, description, column }),
    });
    onClose();
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={handleSubmit}>
        <div className="modal-header">
          <strong>New Card</strong>
          <button type="button" className="btn" onClick={onClose}><X size={15} /></button>
        </div>
        <div className="modal-body">
          <div className="field">
            <label>Title</label>
            <input
              className="input"
              autoFocus
              placeholder="e.g. Add dark mode toggle"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="field">
            <label>Description</label>
            <textarea
              className="textarea"
              placeholder="Details, acceptance criteria..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div className="field">
            <label>Initial Column</label>
            <select
              className="select"
              value={column}
              onChange={(e) => setColumn(e.target.value as ColumnId)}
            >
              {COLUMNS.map((c) => (
                <option key={c.id} value={c.id}>{c.title}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary">Create Card</button>
        </div>
      </form>
    </div>
  );
}

function SettingsModal({ config, onClose }: { config: RepoConfig; onClose: () => void }) {
  const [form, setForm] = useState<RepoConfig>(config);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    await fetch('/api/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(form),
    });
    onClose();
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={handleSave}>
        <div className="modal-header">
          <strong>Repository & Agent Settings</strong>
          <button type="button" className="btn" onClick={onClose}><X size={15} /></button>
        </div>
        <div className="modal-body">
          <div className="field">
            <label>Local Cloned Repo Path</label>
            <input
              className="input"
              placeholder="/Users/roy/git/my-project"
              value={form.repoPath}
              onChange={(e) => setForm({ ...form, repoPath: e.target.value })}
            />
          </div>
          <div className="field">
            <label>Repo-Based Prompt (Background Context for LLM)</label>
            <textarea
              className="textarea"
              placeholder="Describe architecture, conventions, test commands, PR guidelines..."
              value={form.repoPrompt}
              onChange={(e) => setForm({ ...form, repoPrompt: e.target.value })}
            />
          </div>
          <div className="field">
            <label>Local Agent CLI Command</label>
            <input
              className="input"
              value={form.agentCommand}
              onChange={(e) => setForm({ ...form, agentCommand: e.target.value })}
            />
          </div>
          <div className="field">
            <label>Auto-Pickup Delay (seconds for Triage → TODO / TODO / Request AI Update)</label>
            <input
              className="input"
              type="number"
              min={1}
              value={form.autoPickDelaySec}
              onChange={(e) => setForm({ ...form, autoPickDelaySec: Number(e.target.value) || 5 })}
            />
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary">Save Settings</button>
        </div>
      </form>
    </div>
  );
}

function CardModal({
  card,
  onCardUpdated,
  onClose,
}: {
  card: Card;
  onCardUpdated: (updated: Card) => void;
  onClose: () => void;
}) {
  const [commentText, setCommentText] = useState('');
  const [resolving, setResolving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const resolvedPrUrl = resolveCardPrUrl(card);
  const [prDraft, setPrDraft] = useState(resolvedPrUrl ?? '');
  const [prError, setPrError] = useState<string | null>(null);

  useEffect(() => {
    setActionError(null);
  }, [card.id]);

  useEffect(() => {
    setPrDraft(resolvedPrUrl ?? '');
    setPrError(null);
  }, [card.id, resolvedPrUrl]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  async function updateField(patch: Partial<Omit<Card, 'prUrl'>> & { prUrl?: string | null }) {
    const res = await fetch(`/api/cards/${card.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      const updated = (await res.json()) as Card;
      onCardUpdated(updated);
    }
    return res;
  }

  async function savePrUrl(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = prDraft.trim();
    if (!trimmed) {
      const res = await updateField({ prUrl: null });
      if (res.ok) setPrError(null);
      return;
    }
    const normalized = normalizePrUrl(trimmed);
    if (!normalized) {
      setPrError('Enter a valid http(s) PR URL.');
      return;
    }
    const res = await updateField({ prUrl: normalized });
    if (res.ok) {
      setPrError(null);
    } else {
      setPrError('Failed to save PR URL.');
    }
  }

  async function addComment(e: React.FormEvent) {
    e.preventDefault();
    if (!commentText.trim()) return;
    await fetch(`/api/cards/${card.id}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: commentText }),
    });
    setCommentText('');
  }

  async function runNow() {
    setActionError(null);
    await fetch(`/api/cards/${card.id}/run`, { method: 'POST' });
  }

  async function stopNow() {
    setActionError(null);
    await fetch(`/api/cards/${card.id}/stop`, { method: 'POST' });
  }

  async function resolveConflict() {
    setActionError(null);
    setResolving(true);
    try {
      const res = await fetch(`/api/cards/${card.id}/resolve-conflict`, { method: 'POST' });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setActionError(data.error ?? `Failed to start conflict resolution (${res.status}).`);
      }
    } catch {
      setActionError('Failed to start conflict resolution.');
    } finally {
      setResolving(false);
    }
  }

  async function deleteCard() {
    await fetch(`/api/cards/${card.id}`, { method: 'DELETE' });
    onClose();
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <strong>{card.title}</strong>
          <button className="btn" onClick={onClose}><X size={15} /></button>
        </div>
        <div className="modal-body">
          <div className="field">
            <label>Status Column</label>
            <select
              className="select"
              value={card.column}
              onChange={(e) => void updateField({ column: e.target.value as ColumnId })}
            >
              {COLUMNS.map((c) => (
                <option key={c.id} value={c.id}>{c.title}</option>
              ))}
            </select>
          </div>

          <div className="field">
            <label>Pull Request</label>
            {resolvedPrUrl && (
              <a
                className="pr-banner"
                href={resolvedPrUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <span className="pr-banner-main">
                  <GitPullRequest size={15} />
                  <strong>{formatPrLabel(resolvedPrUrl)}</strong>
                  <span className="pr-banner-url">{resolvedPrUrl}</span>
                </span>
                <ExternalLink size={14} />
              </a>
            )}
            <form onSubmit={savePrUrl} className="pr-edit-row">
              <input
                className="input"
                placeholder="https://github.com/owner/repo/pull/123"
                value={prDraft}
                onChange={(e) => {
                  setPrDraft(e.target.value);
                  if (prError) setPrError(null);
                }}
              />
              <button type="submit" className="btn">Pin PR</button>
              {card.prUrl && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => void updateField({ prUrl: null })}
                >
                  Clear
                </button>
              )}
            </form>
            {prError && <span className="field-error">{prError}</span>}
          </div>

          {card.description && (
            <div className="field">
              <label>Description</label>
              <div className="comment">{card.description}</div>
            </div>
          )}

          <div className="field">
            <label>Comments & Agent Updates ({card.comments.length})</label>
            <div className="comments">
              {card.comments.map((c) => (
                <div
                  key={c.id}
                  className={`comment ${c.author === 'agent' ? 'comment-agent' : ''}`}
                >
                  <div className="comment-header">
                    <strong>{c.author === 'agent' ? '🤖 Agent' : '👤 You'}</strong>
                    <time dateTime={c.createdAt} title={new Date(c.createdAt).toLocaleString()}>
                      {formatLogTimestamp(c.createdAt, now)}
                    </time>
                  </div>
                  {c.text}
                </div>
              ))}
            </div>
          </div>

          <form onSubmit={addComment} style={{ display: 'flex', gap: 8 }}>
            <input
              className="input"
              placeholder="Leave a comment or feedback for the AI..."
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
            />
            <button type="submit" className="btn btn-primary">Send</button>
          </form>

          {actionError && <div className="action-error">{actionError}</div>}
        </div>
        <div className="modal-footer">
          <button className="btn btn-danger" onClick={deleteCard}>
            <Trash2 size={14} /> Delete
          </button>
          <div className="modal-footer-actions">
            {(card.agentStatus === 'running' || card.agentStatus === 'queued') && (
              <button className="btn btn-danger" onClick={stopNow}>
                <Square size={13} fill="currentColor" />
                {card.agentStatus === 'running' ? 'Kill Agent' : 'Cancel Queue'}
              </button>
            )}
            {canResolveConflict({ column: card.column, prUrl: resolvedPrUrl }) && (
              <button
                className="btn btn-warning"
                onClick={resolveConflict}
                disabled={card.agentStatus === 'running' || resolving}
              >
                <GitMerge size={14} /> {resolving ? 'Starting...' : 'Resolve Conflict'}
              </button>
            )}
            <button
              className="btn btn-primary"
              onClick={runNow}
              disabled={card.agentStatus === 'running'}
            >
              <Play size={14} /> {card.agentStatus === 'running' ? 'Running...' : 'Run Agent Now'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
