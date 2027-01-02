import {
  Button,
  Column,
  Columns,
  Dropdown,
  Stack,
  Text,
  TextField,
} from 'braid-design-system';
import { RefreshCw } from 'lucide-react';

import {
  isCliArgEnabled,
  toggleCliArg,
  type CliArgOption,
} from '../../shared/cli-args/cli-args';
import type {
  formatModelScanStatus,
  ModelSelectOption,
} from '../model-state/model-state';
import { cx } from '../styles/cx';

import * as baseStyles from '../styles/base.css';
import * as settingsStyles from './SettingsModal/SettingsModal.css';

interface SettingsAgentTabProps {
  agentCommand: string;
  agentModel: string;
  cliBinaryName: string;
  cliArgOptions: CliArgOption[];
  loadingCliArgs: boolean;
  modelOptions: ModelSelectOption[];
  scanningModels: boolean;
  scanStatus: ReturnType<typeof formatModelScanStatus>;
  onAgentCommandChange: (nextCommand: string) => void;
  onAgentModelChange: (nextModel: string) => void;
  onRefreshCliArgs: () => void;
  onScanModels: () => void;
}

export function SettingsAgentTab({
  agentCommand,
  agentModel,
  cliBinaryName,
  cliArgOptions,
  loadingCliArgs,
  modelOptions,
  scanningModels,
  scanStatus,
  onAgentCommandChange,
  onAgentModelChange,
  onRefreshCliArgs,
  onScanModels,
}: SettingsAgentTabProps) {
  return (
    <Stack space="medium">
      <div className={settingsStyles.settingsSectionGroup}>
        <div className={settingsStyles.settingsSectionHeading}>
          <Text size="small" weight="strong">
            CLI Command &amp; Arguments
          </Text>
        </div>
        <Stack space="xsmall">
          <TextField
            id="settings-agent-command"
            label="Local Agent CLI Command"
            value={agentCommand}
            onChange={(e) => onAgentCommandChange(e.currentTarget.value)}
          />
          {(loadingCliArgs || cliArgOptions.length > 0) && (
            <div
              className={settingsStyles.cliArgsBox}
              data-testid="cli-args-box"
              role="group"
              aria-label={`Available ${cliBinaryName} CLI arguments`}
            >
              <div className={settingsStyles.cliArgsHeader}>
                <span>
                  Available{' '}
                  <code className={settingsStyles.cliArgsCode}>
                    {cliBinaryName}
                  </code>{' '}
                  CLI Arguments (from{' '}
                  <code className={settingsStyles.cliArgsCode}>--help</code>)
                </span>
                <button
                  type="button"
                  className={cx(
                    baseStyles.btn,
                    settingsStyles.cliArgsRefreshBtn,
                  )}
                  onClick={onRefreshCliArgs}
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
                <div className={settingsStyles.cliArgsList}>
                  {cliArgOptions.map((option) => {
                    const checked = isCliArgEnabled(agentCommand, option);
                    return (
                      <label
                        key={option.flag}
                        className={settingsStyles.cliArgItem}
                        data-testid="cli-arg-item"
                      >
                        <input
                          type="checkbox"
                          className={settingsStyles.cliArgCheckbox}
                          checked={checked}
                          onChange={(e) =>
                            onAgentCommandChange(
                              toggleCliArg(
                                agentCommand,
                                option,
                                e.target.checked,
                              ),
                            )
                          }
                        />
                        <span className={settingsStyles.cliArgText}>
                          <code className={settingsStyles.cliArgFlag}>
                            {option.label}
                          </code>
                          <span className={settingsStyles.cliArgDesc}>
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
      </div>

      <div className={settingsStyles.settingsSectionGroup}>
        <div className={settingsStyles.settingsSectionHeading}>
          <Text size="small" weight="strong">
            Model Selection
          </Text>
        </div>
        <Stack space="xsmall">
          <Columns space="small" alignY="bottom">
            <Column>
              <Dropdown
                id="settings-agent-model"
                label="Available LLM Model (Local Machine)"
                aria-label="Settings LLM model"
                value={agentModel}
                onChange={(e) => onAgentModelChange(e.currentTarget.value)}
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
                onClick={onScanModels}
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
              settingsStyles.modelScanStatus,
              settingsStyles.modelScanStatusVariant[scanStatus.tone],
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
      </div>
    </Stack>
  );
}
