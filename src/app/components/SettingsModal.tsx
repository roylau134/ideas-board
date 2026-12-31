import { useEffect, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { DEFAULT_CARD_KEY_PREFIX, normalizeCardKeyPrefix } from '../../shared/card-key';
import {
  extractCliBinaryName,
  isCliArgEnabled,
  toggleCliArg,
  type CliArgOption,
} from '../../shared/cli-args';
import {
  normalizeMaxConcurrentCards,
  type LocalModelsState,
  type RepoConfig,
} from '../../shared/types';
import { fetchCliArgsApi, updateConfigApi } from '../api/boardApi';
import { buildModelSelectOptions, formatModelScanStatus } from '../model-state';

interface SettingsModalProps {
  config: RepoConfig;
  localModels?: LocalModelsState;
  scanningModels: boolean;
  modelActionError?: string | null;
  onScanModels: (agentCommand?: string) => Promise<LocalModelsState | null>;
  onConfigSaved?: (config: RepoConfig) => void;
  onClose: () => void;
}

export function SettingsModal({
  config,
  localModels,
  scanningModels,
  modelActionError,
  onScanModels,
  onConfigSaved,
  onClose,
}: SettingsModalProps) {
  const [form, setForm] = useState<RepoConfig>({
    ...config,
    agentModel: config.agentModel ?? '',
    cardKeyPrefix: config.cardKeyPrefix ?? DEFAULT_CARD_KEY_PREFIX,
  });
  const [maxConcurrentInput, setMaxConcurrentInput] = useState(
    String(normalizeMaxConcurrentCards(config.maxConcurrentCards)),
  );
  const [cliArgOptions, setCliArgOptions] = useState<CliArgOption[]>([]);
  const [loadingCliArgs, setLoadingCliArgs] = useState(false);

  const modelOptions = buildModelSelectOptions(localModels, form.agentModel);
  const scanStatus = formatModelScanStatus(localModels, scanningModels, modelActionError);
  const cliBinaryName = extractCliBinaryName(form.agentCommand);
  const cliRawBinary = form.agentCommand.trim().split(/\s+/).filter(Boolean)[0] ?? '';

  useEffect(() => {
    if (!cliRawBinary) {
      setCliArgOptions([]);
      setLoadingCliArgs(false);
      return;
    }

    const controller = new AbortController();
    let cancelled = false;
    setLoadingCliArgs(true);

    const timer = window.setTimeout(() => {
      void fetchCliArgsApi(cliRawBinary, { signal: controller.signal })
        .then((res) => {
          if (cancelled) return;
          if (res.ok) {
            setCliArgOptions(res.data.args);
          } else {
            setCliArgOptions([]);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setCliArgOptions([]);
          }
        })
        .finally(() => {
          if (!cancelled) {
            setLoadingCliArgs(false);
          }
        });
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [cliRawBinary]);

  async function handleRefreshCliArgs() {
    if (!cliRawBinary || loadingCliArgs) return;
    setLoadingCliArgs(true);
    try {
      const res = await fetchCliArgsApi(cliRawBinary, { refresh: true });
      setCliArgOptions(res.ok ? res.data.args : []);
    } finally {
      setLoadingCliArgs(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const maxConcurrentCards = normalizeMaxConcurrentCards(maxConcurrentInput);
    const result = await updateConfigApi({ ...form, maxConcurrentCards });
    if (result.ok) {
      onConfigSaved?.(result.config);
    }
    onClose();
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={handleSave}>
        <div className="modal-header">
          <strong>Repository &amp; Agent Settings</strong>
          <button type="button" className="btn" onClick={onClose} aria-label="Close settings modal">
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
            <label htmlFor="settings-card-key-prefix">Card ID Prefix (JIRA-style)</label>
            <input
              id="settings-card-key-prefix"
              className="input"
              maxLength={10}
              placeholder={DEFAULT_CARD_KEY_PREFIX}
              value={form.cardKeyPrefix ?? ''}
              onChange={(e) => setForm({ ...form, cardKeyPrefix: e.target.value })}
            />
            <span className="field-hint">
              New cards will be numbered like{' '}
              <code>{normalizeCardKeyPrefix(form.cardKeyPrefix)}-1</code>
            </span>
          </div>
          <div className="field">
            <label htmlFor="settings-agent-command">Local Agent CLI Command</label>
            <input
              id="settings-agent-command"
              className="input"
              value={form.agentCommand}
              onChange={(e) => setForm({ ...form, agentCommand: e.target.value })}
            />
            {(loadingCliArgs || cliArgOptions.length > 0) && (
              <div className="cli-args-box" role="group" aria-label={`Available ${cliBinaryName} CLI arguments`}>
                <div className="cli-args-header">
                  <span>
                    Available <code>{cliBinaryName}</code> CLI Arguments (from{' '}
                    <code>--help</code>)
                  </span>
                  <button
                    type="button"
                    className="btn cli-args-refresh-btn"
                    onClick={() => void handleRefreshCliArgs()}
                    disabled={loadingCliArgs}
                    title={`Refresh ${cliBinaryName} --help arguments`}
                  >
                    <RefreshCw size={12} className={loadingCliArgs ? 'spin' : ''} />
                    {loadingCliArgs ? 'Fetching...' : 'Refresh'}
                  </button>
                </div>
                {cliArgOptions.length > 0 && (
                  <div className="cli-args-list">
                    {cliArgOptions.map((option) => {
                      const checked = isCliArgEnabled(form.agentCommand, option);
                      return (
                        <label key={option.flag} className="cli-arg-item">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setForm({
                                ...form,
                                agentCommand: toggleCliArg(
                                  form.agentCommand,
                                  option,
                                  e.target.checked,
                                ),
                              })
                            }
                          />
                          <span className="cli-arg-text">
                            <code className="cli-arg-flag">{option.label}</code>
                            <span className="cli-arg-desc">{option.description}</span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
          <div className="field">
            <label htmlFor="settings-agent-model">Available LLM Model (Local Machine)</label>
            <div className="model-input-row">
              <select
                id="settings-agent-model"
                className="select"
                aria-label="Settings LLM model"
                value={form.agentModel ?? ''}
                onChange={(e) => setForm({ ...form, agentModel: e.target.value })}
              >
                <option value="">Default (CLI default)</option>
                {modelOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn model-modal-scan-btn"
                onClick={() => void onScanModels(form.agentCommand)}
                disabled={scanningModels}
              >
                <RefreshCw size={14} className={scanningModels ? 'spin' : ''} />
                {scanningModels ? 'Scanning...' : 'Scan Models'}
              </button>
            </div>
            <div
              className={`model-scan-status model-scan-status-${scanStatus.tone}`}
              role="status"
            >
              {scanStatus.text}
            </div>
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
          <div className="field">
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={Boolean(form.requirePlanApproval)}
                onChange={(e) => setForm({ ...form, requirePlanApproval: e.target.checked })}
              />
              <span>
                Require plan approval before implementation (LLM drafts a plan in Plan Review
                before making code changes)
              </span>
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
