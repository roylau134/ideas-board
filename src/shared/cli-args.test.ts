import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_AGENT_COMMAND,
  extractCliBinaryName,
  getCliArgOptions,
  isCliArgEnabled,
  toggleCliArg,
} from './cli-args.js';

describe('cli-args', () => {
  it('defaults agent command to agy -p', () => {
    assert.equal(DEFAULT_AGENT_COMMAND, 'agy -p');
  });

  it('extracts CLI binary names from bare commands and full paths', () => {
    assert.equal(extractCliBinaryName('agy -p'), 'agy');
    assert.equal(extractCliBinaryName('/usr/local/bin/agy --sandbox -p'), 'agy');
    assert.equal(extractCliBinaryName('C:\\tools\\claude.exe -p'), 'claude');
    assert.equal(extractCliBinaryName('   '), '');
  });

  it('returns available options for agy and claude, and empty list for unknown commands', () => {
    const agyOptions = getCliArgOptions('agy -p');
    assert.ok(agyOptions.some((o) => o.flag === '-p'));
    assert.ok(agyOptions.some((o) => o.flag === '--dangerously-skip-permissions'));
    assert.ok(agyOptions.some((o) => o.flag === '--sandbox'));

    const claudeOptions = getCliArgOptions('claude -p');
    assert.ok(claudeOptions.some((o) => o.flag === '-p'));
    assert.ok(claudeOptions.some((o) => o.flag === '--verbose'));

    assert.deepEqual(getCliArgOptions('node custom-agent.mjs'), []);
    assert.deepEqual(getCliArgOptions(''), []);
  });

  it('detects enabled flags including aliases', () => {
    const agyOptions = getCliArgOptions('agy');
    const printOpt = agyOptions.find((o) => o.flag === '-p')!;
    const skipOpt = agyOptions.find((o) => o.flag === '--dangerously-skip-permissions')!;

    assert.equal(isCliArgEnabled('agy', printOpt), false);
    assert.equal(isCliArgEnabled('agy -p', printOpt), true);
    assert.equal(isCliArgEnabled('agy --print', printOpt), true);
    assert.equal(isCliArgEnabled('agy --prompt', printOpt), true);
    assert.equal(isCliArgEnabled('agy -p', skipOpt), false);
    assert.equal(isCliArgEnabled('agy --dangerously-skip-permissions -p', skipOpt), true);
  });

  it('toggles flags on and off while keeping -p at the end', () => {
    const agyOptions = getCliArgOptions('agy');
    const printOpt = agyOptions.find((o) => o.flag === '-p')!;
    const skipOpt = agyOptions.find((o) => o.flag === '--dangerously-skip-permissions')!;
    const sandboxOpt = agyOptions.find((o) => o.flag === '--sandbox')!;

    // Adding a flag when -p is present inserts before -p
    const withSkip = toggleCliArg('agy -p', skipOpt, true);
    assert.equal(withSkip, 'agy --dangerously-skip-permissions -p');

    // Adding another flag inserts before -p
    const withSandbox = toggleCliArg(withSkip, sandboxOpt, true);
    assert.equal(withSandbox, 'agy --dangerously-skip-permissions --sandbox -p');

    // Idempotent when already enabled
    assert.equal(toggleCliArg(withSandbox, skipOpt, true), withSandbox);

    // Removing a flag leaves others intact
    const withoutSkip = toggleCliArg(withSandbox, skipOpt, false);
    assert.equal(withoutSkip, 'agy --sandbox -p');

    // Removing -p also strips aliases like --print
    assert.equal(toggleCliArg('agy --print --sandbox', printOpt, false), 'agy --sandbox');

    // Re-enabling -p appends it at the end
    assert.equal(toggleCliArg('agy --sandbox', printOpt, true), 'agy --sandbox -p');
  });
});
