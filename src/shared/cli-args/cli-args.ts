export const DEFAULT_AGENT_COMMAND = 'agy -p';

export interface CliArgOption {
  flag: string;
  aliases?: string[];
  label: string;
  description: string;
}

export interface CliArgsResponse {
  binary: string;
  args: CliArgOption[];
  error?: string;
}

const IGNORED_FLAGS = new Set(['-h', '--help', '-V', '--version']);

// eslint-disable-next-line no-control-regex
const ANSI_ESCAPE_RE = /\u001B\[[0-?]*[ -/]*[@-~]/g;

export const extractCliBinaryName = (agentCommand: string): string => {
  const firstToken = agentCommand.trim().split(/\s+/).filter(Boolean)[0] ?? '';
  if (!firstToken) return '';
  const base = firstToken.split(/[\\/]/).pop() ?? firstToken;
  return base.replace(/\.(exe|cmd|bat)$/i, '').toLowerCase();
};

const getAllFlagNames = (option: CliArgOption): string[] => {
  return [option.flag, ...(option.aliases ?? [])];
};

export const isCliArgEnabled = (
  agentCommand: string,
  option: CliArgOption,
): boolean => {
  const tokens = agentCommand.trim().split(/\s+/).filter(Boolean).slice(1);
  const names = getAllFlagNames(option);
  return tokens.some((token) => names.includes(token));
};

export const toggleCliArg = (
  agentCommand: string,
  option: CliArgOption,
  enabled: boolean,
): string => {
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
      const nextArgs = [
        ...args.slice(0, printIdx),
        option.flag,
        ...args.slice(printIdx),
      ];
      return [cmd, ...nextArgs].join(' ');
    }
  }

  return [cmd, ...args, option.flag].join(' ');
};

interface RawParsedFlag {
  flags: string[];
  description: string;
}

/**
 * Parse CLI `--help` output into a deduplicated list of `CliArgOption` entries.
 * Supports both single-flag columns (`  --flag   Description`) and
 * comma-separated short/long columns (`  -p, --print <prompt>   Description`),
 * and merges explicit alias lines (`Short alias for --print`, `Alias for --print`).
 */
export const parseCliHelpOutput = (helpOutput: string): CliArgOption[] => {
  const cleaned = helpOutput.replace(ANSI_ESCAPE_RE, '');
  const lines = cleaned.split(/\r?\n/);

  const rawEntries: RawParsedFlag[] = [];
  let inSubcommands = false;

  lines.forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed) return;

    if (/^(available\s+)?(sub)?commands\s*:/i.test(trimmed)) {
      inSubcommands = true;
      return;
    }
    if (inSubcommands) {
      if (/^(options|flags|global options)\s*:/i.test(trimmed)) {
        inSubcommands = false;
      } else {
        return;
      }
    }

    // Match indented flag definitions separated from description by 2+ spaces or a tab.
    const match = line.match(
      /^\s+((?:--?[a-zA-Z0-9][a-zA-Z0-9-]*)(?:\s*,\s*--?[a-zA-Z0-9][a-zA-Z0-9-]*)*)(?:\s+(?:<[^>]+>|\[[^\]]+\]|[A-Z][A-Z0-9_-]*))?(?:\s{2,}|\t+)(.+)$/,
    );
    if (!match) return;

    const flagPart = match[1];
    const description = match[2].trim();
    const flags = flagPart
      .split(',')
      .map((s) => s.trim())
      .filter((f) => f.startsWith('-') && !IGNORED_FLAGS.has(f));

    if (flags.length === 0 || !description) return;
    rawEntries.push({ flags, description });
  });

  // First pass: collect alias references like "Short alias for --print" or "Alias for --print"
  const aliasToTarget = new Map<string, string>();
  const targetToAliases = new Map<string, string[]>();

  rawEntries.forEach((entry) => {
    const aliasMatch = entry.description.match(
      /^(?:short\s+)?alias\s+for\s+(--?[a-zA-Z0-9][a-zA-Z0-9-]*)/i,
    );
    if (aliasMatch && entry.flags.length === 1) {
      const aliasFlag = entry.flags[0];
      const targetFlag = aliasMatch[1];
      aliasToTarget.set(aliasFlag, targetFlag);
      const list = targetToAliases.get(targetFlag) ?? [];
      if (!list.includes(aliasFlag)) list.push(aliasFlag);
      targetToAliases.set(targetFlag, list);
    }
  });

  // Second pass: build final CliArgOption list, preferring short flag as primary when available
  const seen = new Set<string>();
  const result: CliArgOption[] = [];

  rawEntries.forEach((entry) => {
    if (entry.flags.length === 1 && aliasToTarget.has(entry.flags[0])) {
      return;
    }

    const allFlags = [...entry.flags];
    entry.flags.forEach((f) => {
      const linked = targetToAliases.get(f);
      if (linked) {
        linked.forEach((alias) => {
          if (!allFlags.includes(alias)) allFlags.push(alias);
        });
      }
    });

    const shortFlag = allFlags.find((f) => /^-[a-zA-Z0-9]$/.test(f));
    const primaryFlag = shortFlag ?? allFlags[0];
    if (seen.has(primaryFlag)) return;
    allFlags.forEach((f) => seen.add(f));

    const aliases = allFlags.filter((f) => f !== primaryFlag);
    const label =
      aliases.length > 0 ? `${primaryFlag}, ${aliases[0]}` : primaryFlag;

    result.push({
      flag: primaryFlag,
      ...(aliases.length > 0 ? { aliases } : {}),
      label,
      description: entry.description,
    });
  });

  return result;
};
