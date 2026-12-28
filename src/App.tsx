import { useEffect, useRef, useState } from 'react';
import { FolderGit2, MessageSquare, Play, Plus, Settings, Trash2, X } from 'lucide-react';
import { formatElapsed } from './progress';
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
  const [nowMs, setNowMs] = useState(() => Date.now());

  const hasRunningCard = state.cards.some((c) => c.agentStatus === 'running');

  useEffect(() => {
    if (!hasRunningCard) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [hasRunningCard]);

  useEffect(() => {
    fetch('/api/state')
      .then((r) => r.json())
      .then((data: BoardState) => setState(data))
      .catch(console.error);

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
    ws.onopen = () => setConnected(true);
    ws.onclose = () => setConnected(false);
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data) as { type: string; data: BoardState };
      if (msg.type === 'state') {
        setState(msg.data);
      }
    };
    return () => ws.close();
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
                {cards.map((card) => {
                  const isRunning = card.agentStatus === 'running';
                  const progress = card.agentProgress;
                  const elapsed =
                    isRunning && progress?.startedAt
                      ? formatElapsed(progress.startedAt, nowMs)
                      : null;

                  return (
                    <div
                      key={card.id}
                      className="card"
                      draggable
                      onDragStart={() => setDraggedCardId(card.id)}
                      onClick={() => setSelectedCardId(card.id)}
                    >
                      <div className="card-title">{card.title}</div>
                      {isRunning && (
                        <div className="card-progress">
                          {progress?.model && (
                            <div className="card-progress-model">{progress.model}</div>
                          )}
                          <div className="card-progress-activity">
                            {progress?.activity || 'Starting agent...'}
                          </div>
                        </div>
                      )}
                      <div className="card-meta">
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <MessageSquare size={12} /> {card.comments.length}
                        </span>
                        {card.agentStatus !== 'idle' && (
                          <span className={`status-pill status-${card.agentStatus}`}>
                            {isRunning && <span className="pulse-dot" />}
                            {card.agentStatus}
                            {elapsed ? ` · ${elapsed}` : ''}
                          </span>
                        )}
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
          nowMs={nowMs}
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
              placeholder="agy -p"
              value={form.agentCommand}
              onChange={(e) => setForm({ ...form, agentCommand: e.target.value })}
            />
            <span className="field-hint">
              For <code>agy -p</code>, <code>--output-format stream-json</code> is added automatically to show live progress.
            </span>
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
  nowMs,
  onClose,
}: {
  card: Card;
  nowMs: number;
  onClose: () => void;
}) {
  const [commentText, setCommentText] = useState('');
  const liveLogRef = useRef<HTMLPreElement | null>(null);
  const stickToBottomRef = useRef(true);

  const isRunning = card.agentStatus === 'running';
  const progress = card.agentProgress;
  const liveLog = progress?.log ?? '';

  useEffect(() => {
    const el = liveLogRef.current;
    if (el && stickToBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [liveLog, card.id]);

  function handleLiveLogScroll() {
    const el = liveLogRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickToBottomRef.current = distanceFromBottom < 32;
  }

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
          <button type="button" className="btn" onClick={onClose}><X size={15} /></button>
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

          {isRunning && (
            <div className="field">
              <label>Live Agent Progress</label>
              <div className="live-progress">
                <div className="live-progress-header">
                  <span className="live-progress-title">
                    <span className="pulse-dot" />
                    Running
                    {progress?.model && (
                      <span className="model-badge">{progress.model}</span>
                    )}
                  </span>
                  <span className="live-progress-elapsed">
                    {progress?.startedAt ? formatElapsed(progress.startedAt, nowMs) : '0s'}
                  </span>
                </div>
                <div className="live-progress-activity">
                  {progress?.activity || 'Waiting for agent output...'}
                </div>
                <pre
                  ref={liveLogRef}
                  className="live-log"
                  onScroll={handleLiveLogScroll}
                >
                  {liveLog || 'Waiting for first output from the agent...'}
                </pre>
              </div>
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
          <button type="button" className="btn btn-danger" onClick={deleteCard}>
            <Trash2 size={14} /> Delete
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={runNow}
            disabled={isRunning}
          >
            <Play size={14} /> {isRunning ? 'Running...' : 'Run Agent Now'}
          </button>
        </div>
      </div>
    </div>
  );
}
