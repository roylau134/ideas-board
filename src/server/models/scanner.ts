import { execFile } from 'node:child_process';

import type { LlmModelOption, LocalModelsState } from '../../shared/types.js';

import {
  parseAgyModelsOutput,
  parseGenericModelsOutput,
  parseLlmModelsOutput,
  parseOllamaListOutput,
  resolveCommandBinary,
  stripAnsiAndControl,
} from './parsers.js';

export interface CommandRunResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  errorCode?: string;
  errorMessage?: string;
}

export type ModelCommandRunner = (
  cmd: string,
  args: string[],
  timeoutMs: number,
) => Promise<CommandRunResult>;

interface ModelProviderProbe {
  source: string;
  cmd: string;
  args: string[];
  parse: (stdout: string) => LlmModelOption[];
}

const DEFAULT_SCAN_TIMEOUT_MS = 15_000;

export const defaultModelCommandRunner: ModelCommandRunner = (
  cmd,
  args,
  timeoutMs,
) =>
  new Promise((resolve) => {
    execFile(
      cmd,
      args,
      {
        timeout: timeoutMs,
        maxBuffer: 2 * 1024 * 1024,
        env: process.env,
      },
      (err, stdout, stderr) => {
        if (!err) {
          resolve({
            stdout: String(stdout ?? ''),
            stderr: String(stderr ?? ''),
            exitCode: 0,
          });
          return;
        }
        const execErr = err as NodeJS.ErrnoException & {
          code?: string | number;
          killed?: boolean;
        };
        const exitCode = typeof execErr.code === 'number' ? execErr.code : null;
        const errorCode =
          typeof execErr.code === 'string' ? execErr.code : undefined;
        resolve({
          stdout: String(stdout ?? ''),
          stderr: String(stderr ?? ''),
          exitCode,
          errorCode,
          errorMessage: execErr.killed
            ? `Command timed out after ${Math.round(timeoutMs / 1000)}s`
            : execErr.message,
        });
      },
    );
  });

const probeForKnownBinary = (
  cmd: string,
  bin: string,
): ModelProviderProbe | null => {
  switch (bin) {
    case 'agy':
      return {
        source: 'agy',
        cmd,
        args: ['models'],
        parse: parseAgyModelsOutput,
      };
    case 'ollama':
      return {
        source: 'ollama',
        cmd,
        args: ['list'],
        parse: parseOllamaListOutput,
      };
    case 'llm':
      return {
        source: 'llm',
        cmd,
        args: ['models'],
        parse: parseLlmModelsOutput,
      };
    case 'opencode':
      return {
        source: 'opencode',
        cmd,
        args: ['models'],
        parse: (stdout) => parseGenericModelsOutput(stdout, 'opencode'),
      };
    default:
      return null;
  }
};

const defaultProbes = (): ModelProviderProbe[] => {
  return [
    {
      source: 'agy',
      cmd: 'agy',
      args: ['models'],
      parse: parseAgyModelsOutput,
    },
    {
      source: 'ollama',
      cmd: 'ollama',
      args: ['list'],
      parse: parseOllamaListOutput,
    },
    {
      source: 'llm',
      cmd: 'llm',
      args: ['models'],
      parse: parseLlmModelsOutput,
    },
    {
      source: 'opencode',
      cmd: 'opencode',
      args: ['models'],
      parse: (stdout) => parseGenericModelsOutput(stdout, 'opencode'),
    },
  ];
};

const formatProbeError = (
  probe: ModelProviderProbe,
  result: CommandRunResult,
): string => {
  const commandLabel = [probe.cmd, ...probe.args].join(' ');
  if (result.errorCode === 'ENOENT') {
    return `Command "${probe.cmd}" was not found on this machine.`;
  }
  const cleanStderr = stripAnsiAndControl(result.stderr)
    .trim()
    .split('\n')
    .pop()
    ?.trim();
  if (cleanStderr) {
    return `${commandLabel} failed: ${cleanStderr}`;
  }
  if (result.errorMessage) {
    return `${commandLabel} failed: ${result.errorMessage}`;
  }
  return `${commandLabel} exited with code ${result.exitCode ?? 'unknown'}.`;
};

export const scanLocalModels = async (options?: {
  agentCommand?: string;
  runner?: ModelCommandRunner;
  timeoutMs?: number;
  now?: Date;
}): Promise<LocalModelsState> => {
  const runner = options?.runner ?? defaultModelCommandRunner;
  const timeoutMs = options?.timeoutMs ?? DEFAULT_SCAN_TIMEOUT_MS;
  const scannedAt = (options?.now ?? new Date()).toISOString();
  const { cmd, bin } = resolveCommandBinary(options?.agentCommand ?? '');

  const primaryProbe = bin ? probeForKnownBinary(cmd, bin) : null;
  if (primaryProbe) {
    const commandLabel = [primaryProbe.cmd, ...primaryProbe.args].join(' ');
    const result = await runner(primaryProbe.cmd, primaryProbe.args, timeoutMs);
    if (result.exitCode !== 0 && result.stdout.trim().length === 0) {
      return {
        models: [],
        scannedAt,
        source: primaryProbe.source,
        command: commandLabel,
        error: formatProbeError(primaryProbe, result),
      };
    }

    const models = primaryProbe.parse(result.stdout);
    if (result.exitCode !== 0 && models.length === 0) {
      return {
        models: [],
        scannedAt,
        source: primaryProbe.source,
        command: commandLabel,
        error: formatProbeError(primaryProbe, result),
      };
    }

    return {
      models,
      scannedAt,
      source: primaryProbe.source,
      command: commandLabel,
    };
  }

  // Generic/custom agent command (or empty): auto-probe supported local CLIs in parallel.
  const probes = defaultProbes();
  const results = await Promise.all(
    probes.map(async (probe) => ({
      probe,
      result: await runner(probe.cmd, probe.args, timeoutMs),
    })),
  );

  const combined: LlmModelOption[] = [];
  const seenIds = new Set<string>();
  const matchedSources: string[] = [];
  const matchedCommands: string[] = [];
  const nonEnoentErrors: string[] = [];

  results.forEach(({ probe, result }) => {
    const commandLabel = [probe.cmd, ...probe.args].join(' ');
    if (result.exitCode === 0) {
      const models = probe.parse(result.stdout);
      matchedSources.push(probe.source);
      matchedCommands.push(commandLabel);
      models.forEach((model) => {
        if (seenIds.has(model.id)) return;
        seenIds.add(model.id);
        combined.push(model);
      });
    } else if (result.errorCode !== 'ENOENT') {
      nonEnoentErrors.push(formatProbeError(probe, result));
    }
  });

  if (matchedSources.length > 0) {
    return {
      models: combined,
      scannedAt,
      source: matchedSources.join(', '),
      command: matchedCommands.join(', '),
    };
  }

  return {
    models: [],
    scannedAt,
    error:
      nonEnoentErrors[0] ??
      'No supported local LLM CLI found on this machine (checked agy, ollama, llm, opencode).',
  };
};
