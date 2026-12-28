import { useState } from 'react';
import { X } from 'lucide-react';
import { COLUMNS, type ColumnId, DEFAULT_NEW_CARD_COLUMN } from '../../shared/types';

export function NewCardModal({ onClose }: { onClose: () => void }) {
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
          <button type="button" className="btn" onClick={onClose}>
            <X size={15} />
          </button>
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
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary">
            Create Card
          </button>
        </div>
      </form>
    </div>
  );
}
