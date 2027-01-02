import { Cpu, RefreshCw } from 'lucide-react';

import { useLocalModelsContext } from '../context/LocalModelsContext/LocalModelsContext';
import {
  buildModelSelectOptions,
  formatModelScanStatus,
} from '../model-state/model-state';

export function ModelSelector() {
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
    <div
      className={`model-selector ${hasError ? 'model-selector-error' : ''}`}
      title={scanStatus.text}
    >
      <Cpu size={14} className="model-selector-icon" aria-hidden="true" />
      <select
        className="model-select"
        aria-label="Available LLM model"
        value={agentModel ?? ''}
        disabled={updatingModel}
        onChange={(e) => void selectModel(e.target.value)}
      >
        <option value="">Default model</option>
        {options.map((opt) => (
          <option key={opt.id} value={opt.id}>
            {opt.label}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="model-scan-btn"
        onClick={() => void scanModels()}
        disabled={scanningModels}
        aria-label="Scan local models"
        title={scanStatus.text}
      >
        <RefreshCw size={12} className={scanningModels ? 'spin' : ''} />
        <span>{scanningModels ? 'Scanning...' : 'Scan'}</span>
      </button>
    </div>
  );
}
