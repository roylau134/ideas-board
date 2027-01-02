import { Box } from 'braid-design-system';
import { Cpu, RefreshCw } from 'lucide-react';

import { useLocalModelsContext } from '../../context/LocalModelsContext/LocalModelsContext';
import {
  buildModelSelectOptions,
  formatModelScanStatus,
} from '../../model-state/model-state';
import { cx } from '../../styles/cx';

import * as baseStyles from '../../styles/base.css';
import * as headerStyles from './ModelSelector.css';

export const ModelSelector = () => {
  const {
    agentModel,
    localModels,
    scanningModels,
    updatingModel,
    modelActionError,
    selectModel,
    scanModels,
  } = useLocalModelsContext();

  const options = buildModelSelectOptions(localModels, agentModel);
  const scanStatus = formatModelScanStatus(
    localModels,
    scanningModels,
    modelActionError,
  );
  const hasError = scanStatus.tone === 'error';

  return (
    <Box
      className={cx(
        headerStyles.modelSelector,
        hasError && headerStyles.modelSelectorError,
      )}
      data-testid="model-selector"
      title={scanStatus.text}
    >
      <Cpu
        size={14}
        className={headerStyles.modelSelectorIcon}
        aria-hidden="true"
      />
      <Box
        component="select"
        className={headerStyles.modelSelect}
        aria-label="Available LLM model"
        value={agentModel ?? ''}
        disabled={updatingModel}
        onChange={(e) =>
          void selectModel((e.currentTarget as HTMLSelectElement).value)
        }
      >
        <Box component="option" value="" className={headerStyles.modelOption}>
          Default model
        </Box>
        {options.map((opt) => (
          <Box
            component="option"
            key={opt.id}
            value={opt.id}
            className={headerStyles.modelOption}
          >
            {opt.label}
          </Box>
        ))}
      </Box>
      <Box
        component="button"
        type="button"
        className={headerStyles.modelScanBtn}
        onClick={() => void scanModels()}
        disabled={scanningModels}
        aria-label="Scan local models"
        title={scanStatus.text}
      >
        <RefreshCw
          size={12}
          className={scanningModels ? baseStyles.spin : undefined}
        />
        <Box component="span">{scanningModels ? 'Scanning...' : 'Scan'}</Box>
      </Box>
    </Box>
  );
};
