import {
  Box,
  Button,
  Heading,
  Inline,
  Tab,
  TabPanel,
  TabPanels,
  Tabs,
  TabsProvider,
} from 'braid-design-system';
import { X } from 'lucide-react';
import { useEffect, useState } from 'react';

import { DEFAULT_CARD_KEY_PREFIX } from '../../../shared/card-key/card-key';
import {
  extractCliBinaryName,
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
import {
  DEFAULT_SETTINGS_TAB,
  getRepositoriesTabLabel,
  type SettingsTabId,
} from '../../settings-tabs/settings-tabs';
import { RepoListEditor } from '../RepoListEditor/RepoListEditor';
import { SettingsAgentTab } from '../SettingsAgentTab';
import { SettingsWorkflowTab } from '../SettingsWorkflowTab';

import * as baseStyles from '../../styles/base.css';
import * as modalStyles from '../../styles/modal.css';
import * as settingsStyles from './SettingsModal.css';

export const SettingsModal = () => {
  const { state, applyConfigUpdate } = useBoard();
  const { localModels, scanningModels, modelActionError, scanModels } =
    useLocalModelsContext();
  const { closeSettings: onClose } = useModals();
  const config = state.config;
  const [activeTab, setActiveTab] =
    useState<SettingsTabId>(DEFAULT_SETTINGS_TAB);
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

  const handleRefreshCliArgs = async () => {
    if (!cliRawBinary || loadingCliArgs) return;
    setLoadingCliArgs(true);
    try {
      const res = await fetchCliArgsApi(cliRawBinary, { refresh: true });
      setCliArgOptions(res.ok ? res.data.args : []);
    } finally {
      setLoadingCliArgs(false);
    }
  };

  const handleReposChange = (
    nextRepos: RepoEntry[],
    nextDefaultRepoId: string,
  ) => {
    const defaultRepo =
      nextRepos.find((r) => r.id === nextDefaultRepoId) ?? nextRepos[0];
    setForm({
      ...form,
      repos: nextRepos,
      defaultRepoId: defaultRepo?.id ?? nextDefaultRepoId,
      repoPath: defaultRepo?.path ?? '',
      repoPrompt: defaultRepo?.prompt ?? '',
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const maxConcurrentCards = normalizeMaxConcurrentCards(maxConcurrentInput);
    const normalized = normalizeRepoConfig({ ...form, maxConcurrentCards });
    const result = await updateConfigApi(normalized);
    if (result.ok) {
      applyConfigUpdate(result.config);
    }
    onClose();
  };

  return (
    <Box className={modalStyles.modalBackdrop} onClick={onClose}>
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
        <Box className={modalStyles.modalHeader}>
          <Heading level="4">Repository &amp; Agent Settings</Heading>
          <Box
            component="button"
            type="button"
            className={baseStyles.btn}
            onClick={onClose}
            aria-label="Close settings modal"
          >
            <X size={15} />
          </Box>
        </Box>
        <TabsProvider
          id="settings-tabs"
          selectedItem={activeTab}
          onChange={(_, item) => setActiveTab(item as SettingsTabId)}
        >
          <Box className={settingsStyles.settingsTabsBar}>
            <Tabs label="Settings sections" divider="full">
              <Tab item="repositories">
                {getRepositoriesTabLabel(repos.length)}
              </Tab>
              <Tab item="agent">Agent &amp; CLI</Tab>
              <Tab item="workflow">Workflow &amp; Board</Tab>
            </Tabs>
          </Box>
          <Box className={modalStyles.modalBody}>
            <TabPanels>
              <TabPanel item="repositories">
                <RepoListEditor
                  repos={repos}
                  defaultRepoId={defaultRepoId}
                  onChange={handleReposChange}
                />
              </TabPanel>
              <TabPanel item="agent">
                <SettingsAgentTab
                  agentCommand={form.agentCommand}
                  agentModel={form.agentModel ?? ''}
                  cliBinaryName={cliBinaryName}
                  cliArgOptions={cliArgOptions}
                  loadingCliArgs={loadingCliArgs}
                  modelOptions={modelOptions}
                  scanningModels={scanningModels}
                  scanStatus={scanStatus}
                  onAgentCommandChange={(agentCommand) =>
                    setForm({ ...form, agentCommand })
                  }
                  onAgentModelChange={(agentModel) =>
                    setForm({ ...form, agentModel })
                  }
                  onRefreshCliArgs={() => void handleRefreshCliArgs()}
                  onScanModels={() => void scanModels(form.agentCommand)}
                />
              </TabPanel>
              <TabPanel item="workflow">
                <SettingsWorkflowTab
                  cardKeyPrefix={form.cardKeyPrefix ?? ''}
                  autoPickDelaySec={form.autoPickDelaySec}
                  maxConcurrentInput={maxConcurrentInput}
                  autoPickupPaused={Boolean(form.autoPickupPaused)}
                  requirePlanApproval={Boolean(form.requirePlanApproval)}
                  onCardKeyPrefixChange={(cardKeyPrefix) =>
                    setForm({ ...form, cardKeyPrefix })
                  }
                  onAutoPickDelayChange={(autoPickDelaySec) =>
                    setForm({ ...form, autoPickDelaySec })
                  }
                  onMaxConcurrentInputChange={setMaxConcurrentInput}
                  onAutoPickupPausedChange={(autoPickupPaused) =>
                    setForm({ ...form, autoPickupPaused })
                  }
                  onRequirePlanApprovalChange={(requirePlanApproval) =>
                    setForm({ ...form, requirePlanApproval })
                  }
                />
              </TabPanel>
            </TabPanels>
          </Box>
        </TabsProvider>
        <Box className={modalStyles.modalFooter}>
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
        </Box>
      </Box>
    </Box>
  );
};
