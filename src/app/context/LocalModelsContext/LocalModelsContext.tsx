import { createContext, useContext, useMemo, type ReactNode } from 'react';

import type { LocalModelsState } from '../../../shared/types';
import { useLocalModels } from '../../hooks/useLocalModels';
import { useBoard } from '../BoardContext/BoardContext';

export interface LocalModelsContextValue {
  agentModel?: string;
  localModels?: LocalModelsState;
  scanningModels: boolean;
  updatingModel: boolean;
  modelActionError: string | null;
  scanModels: (agentCommand?: string) => Promise<LocalModelsState | null>;
  selectModel: (agentModel: string) => Promise<void>;
}

const LocalModelsContext = createContext<LocalModelsContextValue | null>(null);

export const LocalModelsProvider = ({ children }: { children: ReactNode }) => {
  const { state, applyConfigUpdate, applyLocalModelsUpdate } = useBoard();
  const {
    scanningModels,
    updatingModel,
    modelActionError,
    scanModels,
    selectModel,
  } = useLocalModels({
    onConfigUpdated: applyConfigUpdate,
    onLocalModelsUpdated: applyLocalModelsUpdate,
  });

  const value = useMemo<LocalModelsContextValue>(
    () => ({
      agentModel: state.config.agentModel,
      localModels: state.localModels,
      scanningModels,
      updatingModel,
      modelActionError,
      scanModels,
      selectModel,
    }),
    [
      state.config.agentModel,
      state.localModels,
      scanningModels,
      updatingModel,
      modelActionError,
      scanModels,
      selectModel,
    ],
  );

  return (
    <LocalModelsContext.Provider value={value}>
      {children}
    </LocalModelsContext.Provider>
  );
};

export const useLocalModelsContext = (): LocalModelsContextValue => {
  const ctx = useContext(LocalModelsContext);
  if (!ctx) {
    throw new Error(
      'useLocalModelsContext must be used within a LocalModelsProvider',
    );
  }
  return ctx;
};
