import { useState } from 'react';
import {
  Box,
  Button,
  Checkbox,
  Column,
  Columns,
  Dropdown,
  Heading,
  Inline,
  Stack,
  Text,
  Textarea,
  TextField,
} from 'braid-design-system';
import { RefreshCw, X } from 'lucide-react';
import { DEFAULT_CARD_KEY_PREFIX, normalizeCardKeyPrefix } from '../../shared/card-key';
import {
  normalizeMaxConcurrentCards,
  type LocalModelsState,
  type RepoConfig,
} from '../../shared/types';
import { updateConfigApi } from '../api/boardApi';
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

  const modelOptions = buildModelSelectOptions(localModels, form.agentModel);
  const scanStatus = formatModelScanStatus(localModels, scanningModels, modelActionError);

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
      <Box
        component="form"
        background="surface"
        borderRadius="xlarge"
        className="modal"
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSave}
      >
        <div className="modal-header">
          <Heading level="4">Repository &amp; Agent Settings</Heading>
          <button type="button" className="btn" onClick={onClose} aria-label="Close settings modal">
            <X size={15} />
          </button>
        </div>
        <div className="modal-body">
          <Stack space="medium">
            <TextField
              id="settings-repo-path"
              label="Local Cloned Repo Path"
              placeholder="/Users/roy/git/my-project"
              value={form.repoPath}
              onChange={(e) => setForm({ ...form, repoPath: e.currentTarget.value })}
            />
            <Textarea
              id="settings-repo-prompt"
              label="Repo-Based Prompt (Background Context for LLM)"
              placeholder="Describe architecture, conventions, test commands, PR guidelines..."
              value={form.repoPrompt}
              onChange={(e) => setForm({ ...form, repoPrompt: e.currentTarget.value })}
              lines={3}
            />
            <TextField
              id="settings-card-key-prefix"
              label="Card ID Prefix (JIRA-style)"
              placeholder={DEFAULT_CARD_KEY_PREFIX}
              characterLimit={10}
              description={`New cards will be numbered like ${normalizeCardKeyPrefix(form.cardKeyPrefix)}-1`}
              value={form.cardKeyPrefix ?? ''}
              onChange={(e) => setForm({ ...form, cardKeyPrefix: e.currentTarget.value })}
            />
            <TextField
              id="settings-agent-command"
              label="Local Agent CLI Command"
              value={form.agentCommand}
              onChange={(e) => setForm({ ...form, agentCommand: e.currentTarget.value })}
            />
            <Stack space="xsmall">
              <Columns space="small" alignY="bottom">
                <Column>
                  <Dropdown
                    id="settings-agent-model"
                    label="Available LLM Model (Local Machine)"
                    aria-label="Settings LLM model"
                    value={form.agentModel ?? ''}
                    onChange={(e) => setForm({ ...form, agentModel: e.currentTarget.value })}
                  >
                    {[
                      <option key="__default" value="">
                        Default (CLI default)
                      </option>,
                      ...modelOptions.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      )),
                    ]}
                  </Dropdown>
                </Column>
                <Column width="content">
                  <Button
                    type="button"
                    variant="soft"
                    onClick={() => void onScanModels(form.agentCommand)}
                    loading={scanningModels}
                  >
                    <span className="braid-btn-inner">
                      <RefreshCw size={14} className={scanningModels ? 'spin' : ''} />
                      {scanningModels ? 'Scanning...' : 'Scan Models'}
                    </span>
                  </Button>
                </Column>
              </Columns>
              <div
                className={`model-scan-status model-scan-status-${scanStatus.tone}`}
                role="status"
              >
                <Text size="xsmall" tone="secondary">
                  {scanStatus.text}
                </Text>
              </div>
            </Stack>
            <TextField
              id="settings-auto-pick-delay"
              label="Auto-Pickup Delay (seconds for Triage → TODO / TODO / Request AI Update)"
              type="number"
              value={String(form.autoPickDelaySec)}
              onChange={(e) =>
                setForm({ ...form, autoPickDelaySec: Number(e.currentTarget.value) || 5 })
              }
            />
            <TextField
              id="settings-max-concurrent"
              label="Max Concurrent Running Cards"
              type="number"
              value={maxConcurrentInput}
              onChange={(e) => setMaxConcurrentInput(e.currentTarget.value)}
            />
            <Checkbox
              id="settings-pause-pickup"
              label="Pause automatic LLM pickup (keep TODO cards waiting until resumed)"
              checked={Boolean(form.autoPickupPaused)}
              onChange={(e) => setForm({ ...form, autoPickupPaused: e.currentTarget.checked })}
            />
            <Checkbox
              id="settings-require-plan-approval"
              label="Require plan approval before implementation (LLM drafts a plan in Plan Review before making code changes)"
              checked={Boolean(form.requirePlanApproval)}
              onChange={(e) =>
                setForm({ ...form, requirePlanApproval: e.currentTarget.checked })
              }
            />
          </Stack>
        </div>
        <div className="modal-footer">
          <Box width="full">
            <Inline space="small" align="right">
              <Button type="button" size="small" variant="soft" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" size="small" variant="solid">
                Save Settings
              </Button>
            </Inline>
          </Box>
        </div>
      </Box>
    </div>
  );
}
