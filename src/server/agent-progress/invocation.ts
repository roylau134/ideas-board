import path from 'node:path';

export interface AgentInvocation {
  cmd: string;
  args: string[];
  streamFormat: 'stream-json' | 'text';
}

function findOutputFormat(args: string[]): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--output-format' && i + 1 < args.length) {
      return args[i + 1];
    }
    if (arg.startsWith('--output-format=')) {
      return arg.slice('--output-format='.length);
    }
  }
  return undefined;
}

function hasFlag(args: string[], names: string[]): boolean {
  return args.some((arg) =>
    names.some((name) => arg === name || arg.startsWith(`${name}=`)),
  );
}

const DOUBLE_DASH_MODEL_BINS = new Set([
  'agy',
  'claude',
  'codex',
  'gemini',
  'opencode',
  'aider',
]);

function stripFlagWithValue(args: string[], names: string[]): string[] {
  const result: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const exactMatch = names.includes(arg);
    if (exactMatch) {
      if (i + 1 < args.length) {
        i += 1;
      }
      continue;
    }
    if (names.some((name) => arg.startsWith(`${name}=`))) {
      continue;
    }
    result.push(arg);
  }
  return result;
}

function applyModelArgs(
  bin: string,
  baseArgs: string[],
  agentModel?: string,
): string[] {
  const model = agentModel?.trim();
  if (!model) return baseArgs;

  if (DOUBLE_DASH_MODEL_BINS.has(bin)) {
    const cleaned = stripFlagWithValue(baseArgs, ['--model']);
    return ['--model', model, ...cleaned];
  }

  if (bin === 'llm') {
    const cleaned = stripFlagWithValue(baseArgs, ['-m', '--model']);
    return ['-m', model, ...cleaned];
  }

  if (bin === 'ollama') {
    if (baseArgs.length === 0) {
      return ['run', model];
    }
    if (baseArgs[0] === 'run') {
      const hasModelPositional =
        baseArgs.length > 1 && !baseArgs[1].startsWith('-');
      const rest = hasModelPositional ? baseArgs.slice(2) : baseArgs.slice(1);
      return ['run', model, ...rest];
    }
  }

  return baseArgs;
}

export function buildAgentInvocation(
  agentCommand: string,
  prompt: string,
  agentModel?: string,
): AgentInvocation {
  const parts = agentCommand.trim().split(/\s+/).filter(Boolean);
  const [cmd = '', ...rawBaseArgs] = parts;
  const bin = path
    .basename(cmd)
    .replace(/\.(exe|cmd|bat)$/i, '')
    .toLowerCase();
  const baseArgs = applyModelArgs(bin, rawBaseArgs, agentModel);
  const existingFormat = findOutputFormat(baseArgs);

  if (bin === 'agy' && hasFlag(baseArgs, ['-p', '--print', '--prompt'])) {
    if (!existingFormat) {
      // Place --output-format before -p so -p still consumes the trailing prompt argument.
      return {
        cmd,
        args: ['--output-format', 'stream-json', ...baseArgs, prompt],
        streamFormat: 'stream-json',
      };
    }
    return {
      cmd,
      args: [...baseArgs, prompt],
      streamFormat: existingFormat === 'stream-json' ? 'stream-json' : 'text',
    };
  }

  if (bin === 'claude' && hasFlag(baseArgs, ['-p', '--print'])) {
    if (!existingFormat) {
      const extra = ['--output-format', 'stream-json'];
      if (!hasFlag(baseArgs, ['--verbose'])) {
        extra.push('--verbose');
      }
      return {
        cmd,
        args: [...extra, ...baseArgs, prompt],
        streamFormat: 'stream-json',
      };
    }
    return {
      cmd,
      args: [...baseArgs, prompt],
      streamFormat: existingFormat === 'stream-json' ? 'stream-json' : 'text',
    };
  }

  return {
    cmd,
    args: [...baseArgs, prompt],
    streamFormat: existingFormat === 'stream-json' ? 'stream-json' : 'text',
  };
}
