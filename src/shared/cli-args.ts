export const DEFAULT_AGENT_COMMAND = 'agy -p';

export interface CliArgOption {
  flag: string;
  aliases?: string[];
  label: string;
  description: string;
}

const AGY_CLI_ARGS: CliArgOption[] = [
  {
    flag: '-p',
    aliases: ['--print', '--prompt'],
    label: '-p',
    description: 'Run a single prompt non-interactively and print the response (recommended)',
  },
  {
    flag: '--dangerously-skip-permissions',
    label: '--dangerously-skip-permissions',
    description: 'Auto-approve all tool permission requests without prompting',
  },
  {
    flag: '--sandbox',
    label: '--sandbox',
    description: 'Run in a sandbox with terminal restrictions enabled',
  },
  {
    flag: '--no-server',
    label: '--no-server',
    description: 'Run with an embedded language server instead of a shared server',
  },
  {
    flag: '--server',
    label: '--server',
    description: 'Attach to a running shared CLI server (fail if none is running)',
  },
  {
    flag: '--disable-slash-commands',
    label: '--disable-slash-commands',
    description: 'Disable slash command and skill expansion in print mode',
  },
  {
    flag: '--new-project',
    label: '--new-project',
    description: 'Create a new project for this session',
  },
  {
    flag: '--remote-agent',
    label: '--remote-agent',
    description: 'Run conversations using remote agents',
  },
  {
    flag: '--remote-control',
    label: '--remote-control',
    description: 'Create a remote connection for the CLI session on start up',
  },
  {
    flag: '-c',
    aliases: ['--continue'],
    label: '-c',
    description: 'Continue the most recent conversation',
  },
];

const CLAUDE_CLI_ARGS: CliArgOption[] = [
  {
    flag: '-p',
    aliases: ['--print'],
    label: '-p',
    description: 'Run a single prompt non-interactively and print the response (recommended)',
  },
  {
    flag: '--dangerously-skip-permissions',
    label: '--dangerously-skip-permissions',
    description: 'Auto-approve all tool permission requests without prompting',
  },
  {
    flag: '--verbose',
    label: '--verbose',
    description: 'Enable verbose output',
  },
  {
    flag: '-c',
    aliases: ['--continue'],
    label: '-c',
    description: 'Continue the most recent conversation',
  },
];

const CLI_ARGS_BY_BIN: Record<string, CliArgOption[]> = {
  agy: AGY_CLI_ARGS,
  claude: CLAUDE_CLI_ARGS,
};

export function extractCliBinaryName(agentCommand: string): string {
  const firstToken = agentCommand.trim().split(/\s+/).filter(Boolean)[0] ?? '';
  if (!firstToken) return '';
  const base = firstToken.split(/[\\/]/).pop() ?? firstToken;
  return base.replace(/\.(exe|cmd|bat)$/i, '').toLowerCase();
}

export function getCliArgOptions(agentCommand: string): CliArgOption[] {
  const bin = extractCliBinaryName(agentCommand);
  return CLI_ARGS_BY_BIN[bin] ?? [];
}

function getAllFlagNames(option: CliArgOption): string[] {
  return [option.flag, ...(option.aliases ?? [])];
}

export function isCliArgEnabled(agentCommand: string, option: CliArgOption): boolean {
  const tokens = agentCommand.trim().split(/\s+/).filter(Boolean).slice(1);
  const names = getAllFlagNames(option);
  return tokens.some((token) => names.includes(token));
}

export function toggleCliArg(
  agentCommand: string,
  option: CliArgOption,
  enabled: boolean,
): string {
  const tokens = agentCommand.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) {
    return enabled ? option.flag : '';
  }

  const [cmd, ...args] = tokens;
  const names = getAllFlagNames(option);

  if (!enabled) {
    const filtered = args.filter((token) => !names.includes(token));
    return [cmd, ...filtered].join(' ');
  }

  if (args.some((token) => names.includes(token))) {
    return [cmd, ...args].join(' ');
  }

  // Keep -p / --print / --prompt at the end so it consumes the trailing prompt argument.
  const printFlags = ['-p', '--print', '--prompt'];
  if (!printFlags.includes(option.flag)) {
    const printIdx = args.findIndex((token) => printFlags.includes(token));
    if (printIdx !== -1) {
      const nextArgs = [...args.slice(0, printIdx), option.flag, ...args.slice(printIdx)];
      return [cmd, ...nextArgs].join(' ');
    }
  }

  return [cmd, ...args, option.flag].join(' ');
}
