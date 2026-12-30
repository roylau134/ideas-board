import { useState } from 'react';
import { X } from 'lucide-react';
import { normalizeMaxConcurrentCards, type RepoConfig } from '../../shared/types';

export function SettingsModal({ config, onClose }: { config: RepoConfig; onClose: () => void }) {
  const [form, setForm] = useState<RepoConfig>(config);
  const [maxConcurrentInput, setMaxConcurrentInput] = useState(
    String(normalizeMaxConcurrentCards(config.maxConcurrentCards)),
  );

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const maxConcurrentCards = normalizeMaxConcurrentCards(maxConcurrentInput);
    await fetch('/api/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...form, maxConcurrentCards }),
    });
    onClose();
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={handleSave}>
        <div className="modal-header">
          <strong>Repository &amp; Agent Settings</strong>
          <button type="button" className="btn" onClick={onClose}>
            <X size={15} />
          </button>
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
              onChange={(e) =>
                setForm({ ...form, autoPickDelaySec: Number(e.target.value) || 5 })
              }
            />
          </div>
          <div className="field">
            <label htmlFor="settings-max-concurrent">Max Concurrent Running Cards</label>
            <input
              id="settings-max-concurrent"
              className="input"
              type="number"
              min={1}
              value={maxConcurrentInput}
              onChange={(e) => setMaxConcurrentInput(e.target.value)}
            />
          </div>
          <div className="field">
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={Boolean(form.autoPickupPaused)}
                onChange={(e) => setForm({ ...form, autoPickupPaused: e.target.checked })}
              />
              <span>Pause automatic LLM pickup (keep TODO cards waiting until resumed)</span>
            </label>
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary">
            Save Settings
          </button>
        </div>
      </form>
    </div>
  );
}
