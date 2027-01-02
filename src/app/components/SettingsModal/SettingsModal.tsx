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
  TextField,
} from 'braid-design-system';
import { RefreshCw, X } from 'lucide-react';
import { useEffect, useState } from 'react';

import {
  DEFAULT_CARD_KEY_PREFIX,
  normalizeCardKeyPrefix,
} from '../../../shared/card-key/card-key';
import {
  extractCliBinaryName,
  isCliArgEnabled,
  toggleCliArg,
  type CliArgOption,
} from '../../../shared/cli-args/cli-args';
import {
  getNormalizedRepos,
  normalizeRepoConfig,
} from '../../../shared/repos/repos';
import {
  normalizeMaxConcurrentCards,
  type RepoConfig,
  type RepoEntry,
} from '../../../shared/types';
import { fetchCliArgsApi, updateConfigApi } from '../../api/boardApi';
import { useBoard } from '../../context/BoardContext/BoardContext';
import { useLocalModelsContext } from '../../context/LocalModelsContext/LocalModelsContext';
import { useModals } from '../../context/ModalContext/ModalContext';
import {
  buildModelSelectOptions,
  formatModelScanStatus,
} from '../../model-state/model-state';
import { cx } from '../../styles/cx';
import { RepoListEditor } from '../RepoListEditor/RepoListEditor';

import * as baseStyles from '../../styles/base.css';
import * as modalStyles from '../../styles/modal.css';
import * as cliArgsStyles from './SettingsModal.css';

export function SettingsModal() {
  const { state, applyConfigUpdate } = useBoard();
  const { localModels, scanningModels, modelActionError, scanModels } =
    useLocalModelsContext();
  const { closeSettings: onClose } = useModals();
  const config = state.config;
  const [form, setForm] = useState<RepoConfig>(() =>
    normalizeRepoConfig({
      ...config,
      agentModel: config.agentModel ?? '',
      cardKeyPrefix: config.cardKeyPrefix ?? DEFAULT_CARD_KEY_PREFIX,
    }),
  );
  const { repos, defaultRepoId } = getNormalizedRepos(form);
  const [maxConcurrentInput, setMaxConcurrentInput] = useState(
    String(normalizeMaxConcurrentCards(config.maxConcurrentCards)),
  );
  const [cliArgOptions, setCliArgOptions] = useState<CliArgOption[]>([]);
  const [loadingCliArgs, setLoadingCliArgs] = useState(false);

  const modelOptions = buildModelSelectOptions(localModels, form.agentModel);
  const scanStatus = formatModelScanStatus(
    localModels,
    scanningModels,
    modelActionError,
  );
  const cliBinaryName = extractCliBinaryName(form.agentCommand);
  const cliRawBinary =
    form.agentCommand.trim().split(/\s+/).filter(Boolean)[0] ?? '';

  useEffect(() => {
    if (!cliRawBinary) return;

    const controller = new AbortController();
    let cancelled = false;

    const timer = window.setTimeout(() => {
      if (cancelled) return;
      setLoadingCliArgs(true);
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

  function handleReposChange(
    nextRepos: RepoEntry[],
    nextDefaultRepoId: string,
  ) {
    const defaultRepo =
      nextRepos.find((r) => r.id === nextDefaultRepoId) ?? nextRepos[0];
    setForm({
      ...form,
      repos: nextRepos,
      defaultRepoId: defaultRepo?.id ?? nextDefaultRepoId,
      repoPath: defaultRepo?.path ?? '',
      repoPrompt: defaultRepo?.prompt ?? '',
    });
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const maxConcurrentCards = normalizeMaxConcurrentCards(maxConcurrentInput);
    const normalized = normalizeRepoConfig({ ...form, maxConcurrentCards });
    const result = await updateConfigApi(normalized);
    if (result.ok) {
      applyConfigUpdate(result.config);
    }
    onClose();
  }

  return (
    <div className={modalStyles.modalBackdrop} onClick={onClose}>
      <Box
        component="form"
        background="surface"
        borderRadius="xlarge"
        className={modalStyles.modal}
        data-testid="modal"
        data-modal="settings"
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSave}
      >
        <div className={modalStyles.modalHeader}>
          <Heading level="4">Repository &amp; Agent Settings</Heading>
          <button
            type="button"
            className={baseStyles.btn}
            onClick={onClose}
            aria-label="Close settings modal"
          >
            <X size={15} />
          </button>
        </div>
        <div className={modalStyles.modalBody}>
          <Stack space="medium">
            <RepoListEditor
              repos={repos}
              defaultRepoId={defaultRepoId}
              onChange={handleReposChange}
            />
            <TextField
              id="settings-card-key-prefix"
              label="Card ID Prefix (JIRA-style)"
              placeholder={DEFAULT_CARD_KEY_PREFIX}
              characterLimit={10}
              description={`New cards will be numbered like ${normalizeCardKeyPrefix(form.cardKeyPrefix)}-1`}
              value={form.cardKeyPrefix ?? ''}
              onChange={(e) =>
                setForm({ ...form, cardKeyPrefix: e.currentTarget.value })
              }
            />
            <Stack space="xsmall">
              <TextField
                id="settings-agent-command"
                label="Local Agent CLI Command"
                value={form.agentCommand}
                onChange={(e) =>
                  setForm({ ...form, agentCommand: e.currentTarget.value })
                }
              />
              {(loadingCliArgs || cliArgOptions.length > 0) && (
                <div
                  className={cliArgsStyles.cliArgsBox}
                  data-testid="cli-args-box"
                  role="group"
                  aria-label={`Available ${cliBinaryName} CLI arguments`}
                >
                  <div className={cliArgsStyles.cliArgsHeader}>
                    <span>
                      Available{' '}
                      <code className={cliArgsStyles.cliArgsCode}>
                        {cliBinaryName}
                      </code>{' '}
                      CLI Arguments (from{' '}
                      <code className={cliArgsStyles.cliArgsCode}>--help</code>)
                    </span>
                    <button
                      type="button"
                      className={cx(
                        baseStyles.btn,
                        cliArgsStyles.cliArgsRefreshBtn,
                      )}
                      onClick={() => void handleRefreshCliArgs()}
                      disabled={loadingCliArgs}
                      title={`Refresh ${cliBinaryName} --help arguments`}
                    >
                      <RefreshCw
                        size={12}
                        className={loadingCliArgs ? baseStyles.spin : undefined}
                      />
                      {loadingCliArgs ? 'Fetching...' : 'Refresh'}
                    </button>
                  </div>
                  {cliArgOptions.length > 0 && (
                    <div className={cliArgsStyles.cliArgsList}>
                      {cliArgOptions.map((option) => {
                        const checked = isCliArgEnabled(
                          form.agentCommand,
                          option,
                        );
                        return (
                          <label
                            key={option.flag}
                            className={cliArgsStyles.cliArgItem}
                            data-testid="cli-arg-item"
                          >
                            <input
                              type="checkbox"
                              className={cliArgsStyles.cliArgCheckbox}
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
                            <span className={cliArgsStyles.cliArgText}>
                              <code className={cliArgsStyles.cliArgFlag}>
                                {option.label}
                              </code>
                              <span className={cliArgsStyles.cliArgDesc}>
                                {option.description}
                              </span>
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </Stack>
            <Stack space="xsmall">
              <Columns space="small" alignY="bottom">
                <Column>
                  <Dropdown
                    id="settings-agent-model"
                    label="Available LLM Model (Local Machine)"
                    aria-label="Settings LLM model"
                    value={form.agentModel ?? ''}
                    onChange={(e) =>
                      setForm({ ...form, agentModel: e.currentTarget.value })
                    }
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
                    onClick={() => void scanModels(form.agentCommand)}
                    loading={scanningModels}
                  >
                    <span className={baseStyles.braidBtnInner}>
                      <RefreshCw
                        size={14}
                        className={scanningModels ? baseStyles.spin : undefined}
                      />
                      {scanningModels ? 'Scanning...' : 'Scan Models'}
                    </span>
                  </Button>
                </Column>
              </Columns>
              <div
                className={cx(
                  cliArgsStyles.modelScanStatus,
                  cliArgsStyles.modelScanStatusVariant[scanStatus.tone],
                )}
                data-testid="model-scan-status"
                data-tone={scanStatus.tone}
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
                setForm({
                  ...form,
                  autoPickDelaySec: Number(e.currentTarget.value) || 5,
                })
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
              onChange={(e) =>
                setForm({ ...form, autoPickupPaused: e.currentTarget.checked })
              }
            />
            <Checkbox
              id="settings-require-plan-approval"
              label="Require plan approval before implementation (LLM drafts a plan in Plan Review before making code changes)"
              checked={Boolean(form.requirePlanApproval)}
              onChange={(e) =>
                setForm({
                  ...form,
                  requirePlanApproval: e.currentTarget.checked,
                })
              }
            />
          </Stack>
        </div>
        <div className={modalStyles.modalFooter}>
          <Box width="full">
            <Inline space="small" align="right">
              <Button
                type="button"
                size="small"
                variant="soft"
                onClick={onClose}
              >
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
