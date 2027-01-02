import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  DEFAULT_AGENT_COMMAND,
  extractCliBinaryName,
  isCliArgEnabled,
  parseCliHelpOutput,
  toggleCliArg,
  type CliArgOption,
} from './cli-args.js';

describe('cli-args helpers', () => {
  it('defaults agent command to agy -p', () => {
    assert.equal(DEFAULT_AGENT_COMMAND, 'agy -p');
  });

  it('extracts normalized CLI binary name from commands and paths', () => {
    assert.equal(extractCliBinaryName('agy -p'), 'agy');
    assert.equal(
      extractCliBinaryName('/usr/local/bin/agy --sandbox -p'),
      'agy',
    );
    assert.equal(extractCliBinaryName('C:\\tools\\claude.exe -p'), 'claude');
    assert.equal(extractCliBinaryName('   '), '');
  });

  it('parses agy --help output and merges short/long aliases', () => {
    const sampleAgyHelp = `
Usage of agy:
  --dangerously-skip-permissions  Auto-approve all tool permission requests without prompting
  -c                              Short alias for --continue
  --continue                      Continue the most recent conversation
  -p                              Short alias for --print
  --print                         Run a single prompt non-interactively and print the response
  --prompt                        Alias for --print
  --sandbox                       Run in a sandbox with terminal restrictions enabled
  -h                              Show help

Available subcommands:
  models          List available models
`;

    const parsed = parseCliHelpOutput(sampleAgyHelp);
    assert.equal(parsed.length, 4);

    const printOpt = parsed.find((o) => o.flag === '-p');
    assert.ok(printOpt);
    assert.equal(printOpt.label, '-p, --print');
    assert.deepEqual(printOpt.aliases, ['--print', '--prompt']);
    assert.equal(
      printOpt.description,
      'Run a single prompt non-interactively and print the response',
    );

    const continueOpt = parsed.find((o) => o.flag === '-c');
    assert.ok(continueOpt);
    assert.equal(continueOpt.label, '-c, --continue');
    assert.deepEqual(continueOpt.aliases, ['--continue']);

    const skipPerm = parsed.find(
      (o) => o.flag === '--dangerously-skip-permissions',
    );
    assert.ok(skipPerm);
    assert.equal(skipPerm.label, '--dangerously-skip-permissions');
    assert.equal(
      skipPerm.description,
      'Auto-approve all tool permission requests without prompting',
    );
  });

  it('parses GNU/Commander style --help output with comma-separated flags', () => {
    const sampleClaudeHelp = `
Usage: claude [options] [prompt]

Options:
  -p, --print                     Print response and exit
  --dangerously-skip-permissions  Bypass all permission checks
  --output-format <format>        Output format (text, json, stream-json)
  -h, --help                      Display help for command
  -V, --version                   Output the version number
`;

    const parsed = parseCliHelpOutput(sampleClaudeHelp);
    assert.equal(parsed.length, 3);
    assert.deepEqual(parsed[0], {
      flag: '-p',
      aliases: ['--print'],
      label: '-p, --print',
      description: 'Print response and exit',
    });
    assert.equal(parsed[1].flag, '--dangerously-skip-permissions');
    assert.equal(parsed[2].flag, '--output-format');
    assert.equal(
      parsed[2].description,
      'Output format (text, json, stream-json)',
    );
  });

  it('detects enabled flags including aliases', () => {
    const printOpt: CliArgOption = {
      flag: '-p',
      aliases: ['--print', '--prompt'],
      label: '-p, --print',
      description: 'Print mode',
    };

    assert.equal(isCliArgEnabled('agy -p', printOpt), true);
    assert.equal(isCliArgEnabled('agy --print', printOpt), true);
    assert.equal(isCliArgEnabled('agy --prompt', printOpt), true);
    assert.equal(isCliArgEnabled('agy --sandbox', printOpt), false);
  });

  it('toggles flags on and off while keeping -p at the end', () => {
    const printOpt: CliArgOption = {
      flag: '-p',
      aliases: ['--print', '--prompt'],
      label: '-p, --print',
      description: 'Print mode',
    };
    const skipPermOpt: CliArgOption = {
      flag: '--dangerously-skip-permissions',
      label: '--dangerously-skip-permissions',
      description: 'Skip permissions',
    };

    const withSkip = toggleCliArg('agy -p', skipPermOpt, true);
    assert.equal(withSkip, 'agy --dangerously-skip-permissions -p');

    assert.equal(toggleCliArg(withSkip, skipPermOpt, true), withSkip);

    const withoutPrint = toggleCliArg(withSkip, printOpt, false);
    assert.equal(withoutPrint, 'agy --dangerously-skip-permissions');

    assert.equal(
      toggleCliArg('agy --print --sandbox', printOpt, false),
      'agy --sandbox',
    );

    const withPrintAgain = toggleCliArg(withoutPrint, printOpt, true);
    assert.equal(withPrintAgain, 'agy --dangerously-skip-permissions -p');
  });
});
