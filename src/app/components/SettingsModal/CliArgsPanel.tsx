import { Box } from 'braid-design-system';
import { RefreshCw } from 'lucide-react';

import {
  isCliArgEnabled,
  toggleCliArg,
  type CliArgOption,
} from '../../../shared/cli-args/cli-args';
import { cx } from '../../styles/cx';

import * as baseStyles from '../../styles/base.css';
import * as cliArgsStyles from './SettingsModal.css';

interface CliArgsPanelProps {
  cliBinaryName: string;
  agentCommand: string;
  cliArgOptions: CliArgOption[];
  loadingCliArgs: boolean;
  onRefresh: () => void;
  onChangeCommand: (nextCommand: string) => void;
}

export const CliArgsPanel = ({
  cliBinaryName,
  agentCommand,
  cliArgOptions,
  loadingCliArgs,
  onRefresh,
  onChangeCommand,
}: CliArgsPanelProps) => {
  if (!loadingCliArgs && cliArgOptions.length === 0) {
    return null;
  }

  return (
    <Box
      className={cliArgsStyles.cliArgsBox}
      data-testid="cli-args-box"
      role="group"
      aria-label={`Available ${cliBinaryName} CLI arguments`}
    >
      <Box className={cliArgsStyles.cliArgsHeader}>
        <Box component="span">
          Available{' '}
          <Box component="code" className={cliArgsStyles.cliArgsCode}>
            {cliBinaryName}
          </Box>{' '}
          CLI Arguments (from{' '}
          <Box component="code" className={cliArgsStyles.cliArgsCode}>
            --help
          </Box>
          )
        </Box>
        <Box
          component="button"
          type="button"
          className={cx(baseStyles.btn, cliArgsStyles.cliArgsRefreshBtn)}
          onClick={onRefresh}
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
        <Box className={cliArgsStyles.cliArgsList}>
          {cliArgOptions.map((option) => {
            const checked = isCliArgEnabled(agentCommand, option);
            return (
              <Box
                component="label"
                key={option.flag}
                className={cliArgsStyles.cliArgItem}
                data-testid="cli-arg-item"
              >
                <Box
                  component="input"
                  type="checkbox"
                  className={cliArgsStyles.cliArgCheckbox}
                  checked={checked}
                  onChange={(e) =>
                    onChangeCommand(
                      toggleCliArg(
                        agentCommand,
                        option,
                        (e.currentTarget as HTMLInputElement).checked,
                      ),
                    )
                  }
                />
                <Box component="span" className={cliArgsStyles.cliArgText}>
                  <Box component="code" className={cliArgsStyles.cliArgFlag}>
                    {option.label}
                  </Box>
                  <Box component="span" className={cliArgsStyles.cliArgDesc}>
                    {option.description}
                  </Box>
                </Box>
              </Box>
            );
          })}
        </Box>
      )}
    </Box>
  );
};
