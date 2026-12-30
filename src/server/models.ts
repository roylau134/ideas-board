import type { LocalModelsState } from '../shared/types.js';
import {
  scanLocalModels,
  type ModelCommandRunner,
} from './models/scanner.js';
import { store } from './store.js';

export {
  parseAgyModelsOutput,
  parseGenericModelsOutput,
  parseLlmModelsOutput,
  parseOllamaListOutput,
  resolveCommandBinary,
  stripAnsiAndControl,
} from './models/parsers.js';
export {
  defaultModelCommandRunner,
  scanLocalModels,
  type CommandRunResult,
  type ModelCommandRunner,
} from './models/scanner.js';

let inFlightScan: Promise<LocalModelsState> | null = null;

export async function scanAndStoreLocalModels(options?: {
  agentCommand?: string;
  runner?: ModelCommandRunner;
  timeoutMs?: number;
}): Promise<LocalModelsState> {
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
}
