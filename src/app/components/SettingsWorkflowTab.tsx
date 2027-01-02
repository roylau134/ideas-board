import { Box, Checkbox, Stack, Text, TextField } from 'braid-design-system';

import {
  DEFAULT_CARD_KEY_PREFIX,
  normalizeCardKeyPrefix,
} from '../../shared/card-key/card-key';

import * as settingsStyles from './SettingsModal/SettingsModal.css';

interface SettingsWorkflowTabProps {
  cardKeyPrefix: string;
  autoPickDelaySec: number;
  maxConcurrentInput: string;
  autoPickupPaused: boolean;
  requirePlanApproval: boolean;
  onCardKeyPrefixChange: (value: string) => void;
  onAutoPickDelayChange: (value: number) => void;
  onMaxConcurrentInputChange: (value: string) => void;
  onAutoPickupPausedChange: (checked: boolean) => void;
  onRequirePlanApprovalChange: (checked: boolean) => void;
}

export const SettingsWorkflowTab = ({
  cardKeyPrefix,
  autoPickDelaySec,
  maxConcurrentInput,
  autoPickupPaused,
  requirePlanApproval,
  onCardKeyPrefixChange,
  onAutoPickDelayChange,
  onMaxConcurrentInputChange,
  onAutoPickupPausedChange,
  onRequirePlanApprovalChange,
}: SettingsWorkflowTabProps) => {
  return (
    <Stack space="medium">
      <Box className={settingsStyles.settingsSectionGroup}>
        <Box className={settingsStyles.settingsSectionHeading}>
          <Text size="small" weight="strong">
            Board Identification
          </Text>
        </Box>
        <TextField
          id="settings-card-key-prefix"
          label="Card ID Prefix (JIRA-style)"
          placeholder={DEFAULT_CARD_KEY_PREFIX}
          characterLimit={10}
          description={`New cards will be numbered like ${normalizeCardKeyPrefix(cardKeyPrefix)}-1`}
          value={cardKeyPrefix}
          onChange={(e) => onCardKeyPrefixChange(e.currentTarget.value)}
        />
      </Box>

      <Box className={settingsStyles.settingsSectionGroup}>
        <Box className={settingsStyles.settingsSectionHeading}>
          <Text size="small" weight="strong">
            Scheduling &amp; Concurrency
          </Text>
        </Box>
        <Stack space="medium">
          <TextField
            id="settings-auto-pick-delay"
            label="Auto-Pickup Delay (seconds for Triage → TODO / TODO / Request AI Update)"
            type="number"
            value={String(autoPickDelaySec)}
            onChange={(e) =>
              onAutoPickDelayChange(Number(e.currentTarget.value) || 5)
            }
          />
          <TextField
            id="settings-max-concurrent"
            label="Max Concurrent Running Cards"
            type="number"
            value={maxConcurrentInput}
            onChange={(e) => onMaxConcurrentInputChange(e.currentTarget.value)}
          />
        </Stack>
      </Box>

      <Box className={settingsStyles.settingsSectionGroup}>
        <Box className={settingsStyles.settingsSectionHeading}>
          <Text size="small" weight="strong">
            Automation Controls
          </Text>
        </Box>
        <Stack space="medium">
          <Checkbox
            id="settings-pause-pickup"
            label="Pause automatic LLM pickup (keep TODO cards waiting until resumed)"
            checked={autoPickupPaused}
            onChange={(e) => onAutoPickupPausedChange(e.currentTarget.checked)}
          />
          <Checkbox
            id="settings-require-plan-approval"
            label="Require plan approval before implementation (LLM drafts a plan in Plan Review before making code changes)"
            checked={requirePlanApproval}
            onChange={(e) =>
              onRequirePlanApprovalChange(e.currentTarget.checked)
            }
          />
        </Stack>
      </Box>
    </Stack>
  );
};
