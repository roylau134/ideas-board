import { useCallback, useState } from 'react';

import type {
  BoardState,
  LocalModelsState,
  RepoConfig,
} from '../../shared/types';
import { scanLocalModelsApi, updateConfigApi } from '../api/boardApi';

interface UseLocalModelsOptions {
  onConfigUpdated: (config: RepoConfig) => void;
  onLocalModelsUpdated: (
    localModels: LocalModelsState,
    state?: BoardState,
  ) => void;
}

export const useLocalModels = ({
  onConfigUpdated,
  onLocalModelsUpdated,
}: UseLocalModelsOptions) => {
  const [scanningModels, setScanningModels] = useState(false);
  const [updatingModel, setUpdatingModel] = useState(false);
  const [modelActionError, setModelActionError] = useState<string | null>(null);

  const scanModels = useCallback(
    async (agentCommand?: string): Promise<LocalModelsState | null> => {
      setScanningModels(true);
      setModelActionError(null);
      try {
        const result = await scanLocalModelsApi(agentCommand);
        if (!result.ok) {
          setModelActionError(result.error);
          return null;
        }
        onLocalModelsUpdated(result.localModels, result.state);
        return result.localModels;
      } catch (err) {
        setModelActionError(
          err instanceof Error ? err.message : 'Failed to scan local models.',
        );
        return null;
      } finally {
        setScanningModels(false);
      }
    },
    [onLocalModelsUpdated],
  );

  const selectModel = useCallback(
    async (agentModel: string): Promise<void> => {
      setUpdatingModel(true);
      setModelActionError(null);
      try {
        const result = await updateConfigApi({ agentModel });
        if (!result.ok) {
          setModelActionError(result.error);
          return;
        }
        onConfigUpdated(result.config);
      } catch (err) {
        setModelActionError(
          err instanceof Error
            ? err.message
            : 'Failed to update selected model.',
        );
      } finally {
        setUpdatingModel(false);
      }
    },
    [onConfigUpdated],
  );

  return {
    scanningModels,
    updatingModel,
    modelActionError,
    scanModels,
    selectModel,
  };
};
