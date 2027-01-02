import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { AgentProgress } from '../types.js';

import {
  formatBytes,
  formatDuration,
  getAgentProgressHealth,
  getAgentProgressSummary,
  QUIET_THRESHOLD_MS,
  STUCK_THRESHOLD_MS,
} from './progress.js';

describe('progress formatting and health helpers', () => {
  it('formats durations cleanly across seconds, minutes, and hours', () => {
    assert.equal(formatDuration(-500), '0s');
    assert.equal(formatDuration(Number.NaN), '0s');
    assert.equal(formatDuration(0), '0s');
    assert.equal(formatDuration(999), '0s');
    assert.equal(formatDuration(12_400), '12s');
    assert.equal(formatDuration(65_000), '1m 05s');
    assert.equal(formatDuration(3_665_000), '1h 01m 05s');
  });

  it('formats byte counts cleanly', () => {
    assert.equal(formatBytes(0), '0 B');
    assert.equal(formatBytes(512), '512 B');
    assert.equal(formatBytes(2048), '2.0 KB');
    assert.equal(formatBytes(1_572_864), '1.5 MB');
  });

  it('classifies running health into active, quiet, and possibly_stuck', () => {
    assert.equal(getAgentProgressHealth(0), 'active');
    assert.equal(getAgentProgressHealth(QUIET_THRESHOLD_MS - 1), 'active');
    assert.equal(getAgentProgressHealth(QUIET_THRESHOLD_MS), 'quiet');
    assert.equal(getAgentProgressHealth(STUCK_THRESHOLD_MS - 1), 'quiet');
    assert.equal(getAgentProgressHealth(STUCK_THRESHOLD_MS), 'possibly_stuck');
  });

  it('builds progress summaries for active, quiet, stuck, and finished states', () => {
    const startMs = Date.parse('2026-12-28T10:00:00.000Z');
    const base: AgentProgress = {
      pid: 4242,
      mode: 'implement',
      command: 'agy -p',
      streamFormat: 'stream-json',
      startedAt: new Date(startMs).toISOString(),
      lastActivityAt: new Date(startMs + 5_000).toISOString(),
      lastHeartbeatAt: new Date(startMs + 5_000).toISOString(),
      phase: 'tool_use',
      currentActivity: 'Running run_command: npm test',
      eventCount: 4,
      outputBytes: 1024,
      recentSteps: [],
    };

    const active = getAgentProgressSummary(base, 'running', startMs + 6_000);
    assert.equal(active.health, 'active');
    assert.equal(active.healthLabel, 'Active');
    assert.equal(active.elapsedLabel, '6s');
    assert.equal(active.activityStatusText, 'Active just now');

    const quiet = getAgentProgressSummary(base, 'running', startMs + 50_000);
    assert.equal(quiet.health, 'quiet');
    assert.equal(quiet.healthLabel, 'Working quietly');
    assert.equal(quiet.activityStatusText, 'No output for 45s (still running)');

    const stuck = getAgentProgressSummary(base, 'running', startMs + 130_000);
    assert.equal(stuck.health, 'possibly_stuck');
    assert.equal(stuck.healthLabel, 'Possibly stuck');
    assert.equal(
      stuck.activityStatusText,
      'No output for 2m 05s — may be stuck',
    );

    const noEventsYet = getAgentProgressSummary(
      { ...base, eventCount: 0, lastActivityAt: base.startedAt },
      'running',
      startMs + 10_000,
    );
    assert.equal(
      noEventsYet.activityStatusText,
      'Waiting for first output (10s)',
    );

    const finished = getAgentProgressSummary(
      {
        ...base,
        phase: 'completed',
        finishedAt: new Date(startMs + 75_000).toISOString(),
      },
      'idle',
      startMs + 500_000,
    );
    assert.equal(finished.health, 'done');
    assert.equal(finished.elapsedLabel, '1m 15s');
    assert.equal(finished.activityStatusText, 'Finished in 1m 15s');

    const stopped = getAgentProgressSummary(
      {
        ...base,
        phase: 'stopped',
        finishedAt: new Date(startMs + 20_000).toISOString(),
      },
      'idle',
      startMs + 90_000,
    );
    assert.equal(stopped.health, 'stopped');
    assert.equal(stopped.healthLabel, 'Stopped');

    const outOfCredit = getAgentProgressSummary(
      {
        ...base,
        phase: 'out_of_credit',
        finishedAt: new Date(startMs + 35_000).toISOString(),
      },
      'out_of_credit',
      startMs + 90_000,
    );
    assert.equal(outOfCredit.health, 'out_of_credit');
    assert.equal(outOfCredit.healthLabel, 'Out of credit');
    assert.equal(outOfCredit.phaseLabel, 'Out of credit');
  });
});
