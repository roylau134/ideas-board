import {
  Box,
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

export const SettingsAgentTab = ({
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
}: SettingsAgentTabProps) => {
  return (
    <Stack space="medium">
      <Box className={settingsStyles.settingsSectionGroup}>
        <Box className={settingsStyles.settingsSectionHeading}>
          <Text size="small" weight="strong">
            CLI Command &amp; Arguments
          </Text>
        </Box>
        <Stack space="xsmall">
          <TextField
            id="settings-agent-command"
            label="Local Agent CLI Command"
            value={agentCommand}
            onChange={(e) => onAgentCommandChange(e.currentTarget.value)}
          />
          {(loadingCliArgs || cliArgOptions.length > 0) && (
            <Box
              className={settingsStyles.cliArgsBox}
              data-testid="cli-args-box"
              role="group"
              aria-label={`Available ${cliBinaryName} CLI arguments`}
            >
              <Box className={settingsStyles.cliArgsHeader}>
                <Box component="span">
                  Available{' '}
                  <Box component="code" className={settingsStyles.cliArgsCode}>
                    {cliBinaryName}
                  </Box>{' '}
                  CLI Arguments (from{' '}
                  <Box component="code" className={settingsStyles.cliArgsCode}>
                    --help
                  </Box>
                  )
                </Box>
                <Box
                  component="button"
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
                </Box>
              </Box>
              {cliArgOptions.length > 0 && (
                <Box className={settingsStyles.cliArgsList}>
                  {cliArgOptions.map((option) => {
                    const checked = isCliArgEnabled(agentCommand, option);
                    return (
                      <Box
                        component="label"
                        key={option.flag}
                        className={settingsStyles.cliArgItem}
                        data-testid="cli-arg-item"
                      >
                        <Box
                          component="input"
                          type="checkbox"
                          className={settingsStyles.cliArgCheckbox}
                          checked={checked}
                          onChange={(e) =>
                            onAgentCommandChange(
                              toggleCliArg(
                                agentCommand,
                                option,
                                (e.currentTarget as HTMLInputElement).checked,
                              ),
                            )
                          }
                        />
                        <Box
                          component="span"
                          className={settingsStyles.cliArgText}
                        >
                          <Box
                            component="code"
                            className={settingsStyles.cliArgFlag}
                          >
                            {option.label}
                          </Box>
                          <Box
                            component="span"
                            className={settingsStyles.cliArgDesc}
                          >
                            {option.description}
                          </Box>
                        </Box>
                      </Box>
                    );
                  })}
                </Box>
              )}
            </Box>
          )}
        </Stack>
      </Box>

      <Box className={settingsStyles.settingsSectionGroup}>
        <Box className={settingsStyles.settingsSectionHeading}>
          <Text size="small" weight="strong">
            Model Selection
          </Text>
        </Box>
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
                  <Box component="option" key="__default" value="">
                    Default (CLI default)
                  </Box>,
                  ...modelOptions.map((opt) => (
                    <Box component="option" key={opt.id} value={opt.id}>
                      {opt.label}
                    </Box>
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
                <Box component="span" className={baseStyles.braidBtnInner}>
                  <RefreshCw
                    size={14}
                    className={scanningModels ? baseStyles.spin : undefined}
                  />
                  {scanningModels ? 'Scanning...' : 'Scan Models'}
                </Box>
              </Button>
            </Column>
          </Columns>
          <Box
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
          </Box>
        </Stack>
      </Box>
    </Stack>
  );
};
