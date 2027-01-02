import assert from 'node:assert/strict';
import { describe, it, beforeEach } from 'node:test';

import { clearCliArgsCache, fetchCliArgs } from './cli-args.js';

describe('server fetchCliArgs', () => {
  beforeEach(() => {
    clearCliArgsCache();
  });

  it('auto-fetches and parses flags from `<binary> --help`', async () => {
    const calls: Array<{ binary: string; args: string[] }> = [];
    const result = await fetchCliArgs({
      agentCommand: '/usr/local/bin/agy -p',
      runner: async (binary, args) => {
        calls.push({ binary, args });
        return {
          stdout: `
Usage of agy:
  --dangerously-skip-permissions  Auto-approve all tool permission requests without prompting
  -p                              Short alias for --print
  --print                         Run a single prompt non-interactively and print the response
  --sandbox                       Run in a sandbox with terminal restrictions enabled
`,
          stderr: '',
          exitCode: 0,
        };
      },
    });

    assert.deepEqual(calls, [
      { binary: '/usr/local/bin/agy', args: ['--help'] },
    ]);
    assert.equal(result.binary, 'agy');
    assert.equal(result.error, undefined);
    assert.equal(result.args.length, 3);
    assert.equal(result.args[1].flag, '-p');
    assert.equal(
      result.args[1].description,
      'Run a single prompt non-interactively and print the response',
    );
  });

  it('falls back to stderr when CLI prints help to stderr with non-zero exit', async () => {
    const result = await fetchCliArgs({
      agentCommand: 'claude -p',
      runner: async () => ({
        stdout: '',
        stderr: `
Options:
  -p, --print   Print response and exit
  --verbose     Enable verbose logging
`,
        exitCode: 1,
        error: 'Command exited with code 1',
      }),
    });

    assert.equal(result.binary, 'claude');
    assert.equal(result.error, undefined);
    assert.equal(result.args.length, 2);
    assert.equal(result.args[0].flag, '-p');
  });

  it('returns empty args and error when binary is not found', async () => {
    const result = await fetchCliArgs({
      agentCommand: 'nonexistent-cli-xyz -p',
      runner: async () => ({
        stdout: '',
        stderr: '',
        exitCode: null,
        error: 'spawn nonexistent-cli-xyz ENOENT',
      }),
    });

    assert.equal(result.binary, 'nonexistent-cli-xyz');
    assert.deepEqual(result.args, []);
    assert.match(result.error ?? '', /ENOENT/);
  });

  it('returns empty args without invoking runner for blank command', async () => {
    let called = false;
    const result = await fetchCliArgs({
      agentCommand: '   ',
      runner: async () => {
        called = true;
        return { stdout: '', stderr: '', exitCode: 0 };
      },
    });

    assert.equal(called, false);
    assert.equal(result.binary, '');
    assert.deepEqual(result.args, []);
  });
});
