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

export function buildAgentInvocation(agentCommand: string, prompt: string): AgentInvocation {
  const parts = agentCommand.trim().split(/\s+/).filter(Boolean);
  const [cmd = '', ...baseArgs] = parts;
  const bin = path.basename(cmd).replace(/\.(exe|cmd|bat)$/i, '').toLowerCase();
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
