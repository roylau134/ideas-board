import type { LocalModelsState } from '../../shared/types';

export interface ModelSelectOption {
  id: string;
  label: string;
  source?: string;
  isConfiguredFallback?: boolean;
}

export interface ModelScanStatusDisplay {
  tone: 'idle' | 'scanning' | 'success' | 'warning' | 'error';
  text: string;
}

export const buildModelSelectOptions = (
  localModels: LocalModelsState | undefined,
  selectedModel: string | undefined,
): ModelSelectOption[] => {
  const models = localModels?.models ?? [];
  const options: ModelSelectOption[] = models.map((model) => ({
    id: model.id,
    label: model.label || model.id,
    ...(model.source ? { source: model.source } : {}),
  }));

  const trimmedSelected = selectedModel?.trim() ?? '';
  if (trimmedSelected && !options.some((opt) => opt.id === trimmedSelected)) {
    options.unshift({
      id: trimmedSelected,
      label: `${trimmedSelected} (configured)`,
      isConfiguredFallback: true,
    });
  }

  return options;
};

export const formatModelScanStatus = (
  localModels: LocalModelsState | undefined,
  scanning: boolean,
  overrideError?: string | null,
): ModelScanStatusDisplay => {
  if (scanning) {
    return {
      tone: 'scanning',
      text: 'Scanning local machine for available models...',
    };
  }

  if (overrideError) {
    return {
      tone: 'error',
      text: overrideError,
    };
  }

  if (localModels?.error) {
    return {
      tone: 'error',
      text: localModels.error,
    };
  }

  if (!localModels?.scannedAt) {
    return {
      tone: 'idle',
      text: 'Click "Scan Models" to detect models available on this local machine.',
    };
  }

  const count = localModels.models.length;
  const via = localModels.command ? ` via ${localModels.command}` : '';

  if (count === 0) {
    return {
      tone: 'warning',
      text: `No local models detected${via}.`,
    };
  }

  return {
    tone: 'success',
    text: `Found ${count} local model${count === 1 ? '' : 's'}${via}.`,
  };
};
