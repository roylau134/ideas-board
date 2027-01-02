import type { LocalModelsState } from '../../shared/types.js';
import { store } from '../store.js';

import { scanLocalModels, type ModelCommandRunner } from './scanner.js';

export {
  parseAgyModelsOutput,
  parseGenericModelsOutput,
  parseLlmModelsOutput,
  parseOllamaListOutput,
  resolveCommandBinary,
  stripAnsiAndControl,
} from './parsers.js';
export {
  defaultModelCommandRunner,
  scanLocalModels,
  type CommandRunResult,
  type ModelCommandRunner,
} from './scanner.js';

let inFlightScan: Promise<LocalModelsState> | null = null;

export const scanAndStoreLocalModels = async (options?: {
  agentCommand?: string;
  runner?: ModelCommandRunner;
  timeoutMs?: number;
}): Promise<LocalModelsState> => {
  if (inFlightScan && !options?.agentCommand && !options?.runner) {
    return inFlightScan;
  }

  const effectiveCommand =
    options?.agentCommand !== undefined
      ? options.agentCommand
      : store.getState().config.agentCommand;

  const task = scanLocalModels({
    agentCommand: effectiveCommand,
    runner: options?.runner,
    timeoutMs: options?.timeoutMs,
  }).then((result) => store.setLocalModels(result));

  if (!options?.agentCommand && !options?.runner) {
    inFlightScan = task;
    try {
      return await task;
    } finally {
      inFlightScan = null;
    }
  }

  return task;
};
