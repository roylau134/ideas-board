import { Cpu, RefreshCw } from 'lucide-react';

import type { LocalModelsState } from '../../shared/types';
import { buildModelSelectOptions, formatModelScanStatus } from '../model-state';

interface ModelSelectorProps {
  selectedModel?: string;
  localModels?: LocalModelsState;
  scanningModels: boolean;
  updatingModel: boolean;
  modelActionError?: string | null;
  onSelectModel: (modelId: string) => void;
  onScanModels: () => void;
}

export function ModelSelector({
  selectedModel,
  localModels,
  scanningModels,
  updatingModel,
  modelActionError,
  onSelectModel,
  onScanModels,
}: ModelSelectorProps) {
  const options = buildModelSelectOptions(localModels, selectedModel);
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
        value={selectedModel ?? ''}
        disabled={updatingModel}
        onChange={(e) => onSelectModel(e.target.value)}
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
        onClick={onScanModels}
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
