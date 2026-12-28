import { useEffect, useState } from 'react';
import { FolderGit2, MessageSquare, Play, Plus, Settings, Trash2, X } from 'lucide-react';
import { connectBoardSocket, mergeInitialBoardState, upsertCard } from './boardState';
import { BoardState, Card, COLUMNS, ColumnId, DEFAULT_NEW_CARD_COLUMN, RepoConfig } from './types';

export default function App() {
  const [state, setState] = useState<BoardState>({
    config: { repoPath: '', repoPrompt: '', agentCommand: 'agy', autoPickDelaySec: 5 },
    cards: [],
  });
  const [connected, setConnected] = useState(false);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showNewCard, setShowNewCard] = useState(false);
  const [draggedCardId, setDraggedCardId] = useState<string | null>(null);

  useEffect(() => {
    let disposed = false;
    let receivedLiveState = false;

    fetch('/api/state')
      .then((r) => {
        if (!r.ok) {
          throw new Error(`Failed to load board state (${r.status})`);
        }
        return r.json() as Promise<BoardState>;
      })
      .then((data) => {
        if (disposed || receivedLiveState) return;
        setState((prev) => mergeInitialBoardState(prev, data));
      })
      .catch(console.error);

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const disposeSocket = connectBoardSocket({
      url: `${protocol}//${window.location.host}/ws`,
      onStatusChange: setConnected,
      onState: (data) => {
        if (disposed) return;
        receivedLiveState = true;
        setState(data);
      },
    });

    return () => {
      disposed = true;
      disposeSocket();
    };
  }, []);

  const selectedCard = state.cards.find((c) => c.id === selectedCardId) ?? null;

  async function moveCard(cardId: string, column: ColumnId) {
    await fetch(`/api/cards/${cardId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ column }),
    });
  }

  return (
    <div className="app">
      <header className="header">
        <div className="header-left">
          <h1 className="header-title">Ideas Board</h1>
          <span className={`badge ${connected ? '' : 'offline'}`}>
            {connected ? 'Live' : 'Disconnected'}
          </span>
          <button className="repo-pill" onClick={() => setShowSettings(true)}>
            <FolderGit2 size={15} />
            <span>{state.config.repoPath || 'Set local repo path...'}</span>
          </button>
        </div>

        <div className="header-actions">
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
                {cards.map((card) => (
                  <div
                    key={card.id}
                    className="card"
                    draggable
                    onDragStart={() => setDraggedCardId(card.id)}
                    onClick={() => setSelectedCardId(card.id)}
                  >
                    <div className="card-title">{card.title}</div>
                    <div className="card-meta">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <MessageSquare size={12} /> {card.comments.length}
                      </span>
                      {card.agentStatus !== 'idle' && (
                        <span className={`status-pill status-${card.agentStatus}`}>
                          {card.agentStatus}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          );
        })}
      </main>

      {showNewCard && (
        <NewCardModal
          onClose={() => setShowNewCard(false)}
          onCreated={(card) => setState((prev) => upsertCard(prev, card))}
        />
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
          onClose={() => setSelectedCardId(null)}
        />
      )}
    </div>
  );
}

function NewCardModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (card: Card) => void;
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [column, setColumn] = useState<ColumnId>(DEFAULT_NEW_CARD_COLUMN);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/cards', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, description, column }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? `Failed to create card (${res.status})`);
      }
      const created = (await res.json()) as Card;
      onCreated(created);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create card');
    } finally {
      setSubmitting(false);
    }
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
          {error && (
            <div style={{ color: 'var(--danger)', fontSize: '0.85rem' }}>{error}</div>
          )}
        </div>
        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose} disabled={submitting}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? 'Creating...' : 'Create Card'}
          </button>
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

function CardModal({ card, onClose }: { card: Card; onClose: () => void }) {
  const [commentText, setCommentText] = useState('');

  async function updateField(patch: Partial<Card>) {
    await fetch(`/api/cards/${card.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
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
    await fetch(`/api/cards/${card.id}/run`, { method: 'POST' });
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
                    <span>{new Date(c.createdAt).toLocaleTimeString()}</span>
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
        </div>
        <div className="modal-footer">
          <button className="btn btn-danger" onClick={deleteCard}>
            <Trash2 size={14} /> Delete
          </button>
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
  );
}
