import { execFile } from 'node:child_process';

import {
  extractCliBinaryName,
  parseCliHelpOutput,
  type CliArgsResponse,
} from '../../shared/cli-args/cli-args.js';

export interface HelpCommandResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  error?: string;
}

export type CliArgsCommandRunner = (
  binary: string,
  args: string[],
  timeoutMs: number,
) => Promise<HelpCommandResult>;

const DEFAULT_TIMEOUT_MS = 5_000;

const helpCache = new Map<string, CliArgsResponse>();

export const clearCliArgsCache = (): void => {
  helpCache.clear();
};

export const defaultHelpCommandRunner = (
  binary: string,
  args: string[],
  timeoutMs: number,
): Promise<HelpCommandResult> => {
  return new Promise((resolve) => {
    execFile(
      binary,
      args,
      {
        timeout: timeoutMs,
        maxBuffer: 1024 * 1024,
        windowsHide: true,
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
        const code =
          typeof (err as { code?: unknown }).code === 'number'
            ? (err as { code: number }).code
            : null;
        resolve({
          stdout: String(stdout ?? ''),
          stderr: String(stderr ?? ''),
          exitCode: code,
          error: err.message,
        });
      },
    );
  });
};

const extractRawBinaryToken = (agentCommand: string): string => {
  return agentCommand.trim().split(/\s+/).filter(Boolean)[0] ?? '';
};

export const fetchCliArgs = async (options: {
  agentCommand: string;
  refresh?: boolean;
  runner?: CliArgsCommandRunner;
  timeoutMs?: number;
}): Promise<CliArgsResponse> => {
  const rawBinary = extractRawBinaryToken(options.agentCommand);
  const binary = extractCliBinaryName(options.agentCommand);

  if (!rawBinary || !binary) {
    return { binary: '', args: [] };
  }

  const useCache = !options.runner && !options.refresh;
  if (useCache) {
    const cached = helpCache.get(rawBinary);
    if (cached) return cached;
  }

  const runner = options.runner ?? defaultHelpCommandRunner;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const result = await runner(rawBinary, ['--help'], timeoutMs);
  const combinedOutput = result.stdout.trim() ? result.stdout : result.stderr;
  const parsed = parseCliHelpOutput(combinedOutput);

  const response: CliArgsResponse =
    parsed.length > 0
      ? { binary, args: parsed }
      : {
          binary,
          args: [],
          ...(result.error ? { error: result.error } : {}),
        };

  if (!options.runner && parsed.length > 0) {
    helpCache.set(rawBinary, response);
  }

  return response;
};
