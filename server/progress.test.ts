import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  formatBytes,
  formatDuration,
  getAgentProgressHealth,
  getAgentProgressSummary,
  QUIET_THRESHOLD_MS,
  STUCK_THRESHOLD_MS,
} from '../src/progress.js';
import type { AgentProgress, Card } from '../src/types.js';
import {
  AgentProgressTracker,
  buildAgentInvocation,
  parseProgressLine,
  stripAnsi,
  summarizeToolTarget,
} from './agent-progress.js';
import { extractPrUrl } from './pr-sync.js';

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
    assert.equal(stuck.activityStatusText, 'No output for 2m 05s — may be stuck');

    const noEventsYet = getAgentProgressSummary(
      { ...base, eventCount: 0, lastActivityAt: base.startedAt },
      'running',
      startMs + 10_000,
    );
    assert.equal(noEventsYet.activityStatusText, 'Waiting for first output (10s)');

    const finished = getAgentProgressSummary(
      { ...base, phase: 'completed', finishedAt: new Date(startMs + 75_000).toISOString() },
      'idle',
      startMs + 500_000,
    );
    assert.equal(finished.health, 'done');
    assert.equal(finished.elapsedLabel, '1m 15s');
    assert.equal(finished.activityStatusText, 'Finished in 1m 15s');

    const stopped = getAgentProgressSummary(
      { ...base, phase: 'stopped', finishedAt: new Date(startMs + 20_000).toISOString() },
      'idle',
      startMs + 90_000,
    );
    assert.equal(stopped.health, 'stopped');
    assert.equal(stopped.healthLabel, 'Stopped');
  });
});

describe('buildAgentInvocation', () => {
  it('injects --output-format stream-json before -p for agy print mode', () => {
    const inv = buildAgentInvocation('agy -p', 'Implement feature');
    assert.equal(inv.cmd, 'agy');
    assert.deepEqual(inv.args, ['--output-format', 'stream-json', '-p', 'Implement feature']);
    assert.equal(inv.streamFormat, 'stream-json');

    const fullPath = buildAgentInvocation('/usr/local/bin/agy --model neon -p', 'Prompt');
    assert.equal(fullPath.cmd, '/usr/local/bin/agy');
    assert.deepEqual(fullPath.args, [
      '--output-format',
      'stream-json',
      '--model',
      'neon',
      '-p',
      'Prompt',
    ]);
    assert.equal(fullPath.streamFormat, 'stream-json');
  });

  it('respects explicit --output-format flags for agy', () => {
    const textExplicit = buildAgentInvocation('agy --output-format text -p', 'Prompt');
    assert.deepEqual(textExplicit.args, ['--output-format', 'text', '-p', 'Prompt']);
    assert.equal(textExplicit.streamFormat, 'text');

    const streamExplicit = buildAgentInvocation('agy --output-format=stream-json -p', 'Prompt');
    assert.deepEqual(streamExplicit.args, ['--output-format=stream-json', '-p', 'Prompt']);
    assert.equal(streamExplicit.streamFormat, 'stream-json');
  });

  it('does not inject --output-format for non-print agy or generic commands', () => {
    const nonPrint = buildAgentInvocation('agy', 'Prompt');
    assert.deepEqual(nonPrint.args, ['Prompt']);
    assert.equal(nonPrint.streamFormat, 'text');

    const nodeCmd = buildAgentInvocation('node -e process.exit(0)', 'Prompt');
    assert.equal(nodeCmd.cmd, 'node');
    assert.deepEqual(nodeCmd.args, ['-e', 'process.exit(0)', 'Prompt']);
    assert.equal(nodeCmd.streamFormat, 'text');
  });

  it('injects stream-json and verbose for claude print mode', () => {
    const inv = buildAgentInvocation('claude -p', 'Fix bug');
    assert.deepEqual(inv.args, [
      '--output-format',
      'stream-json',
      '--verbose',
      '-p',
      'Fix bug',
    ]);
    assert.equal(inv.streamFormat, 'stream-json');
  });
});

describe('stream-json and plain-text progress parser', () => {
  const fixedDate = new Date(2026, 11, 28, 10, 15, 30);

  it('strips ANSI escape sequences', () => {
    assert.equal(stripAnsi('\x1b[32mPASS\x1b[0m tests'), 'PASS tests');
  });

  it('summarizes tool parameters cleanly', () => {
    assert.equal(summarizeToolTarget({ CommandLine: 'npm test', toolSummary: 'Run unit tests' }), 'Run unit tests');
    assert.equal(summarizeToolTarget({ Path: '/repo/server/agent.ts' }), '/repo/server/agent.ts');
    assert.equal(summarizeToolTarget({ custom: 'hello world' }), 'hello world');
  });

  it('parses agy/Gemini stream-json events', () => {
    const init = parseProgressLine(
      JSON.stringify({ type: 'init', session_id: 'abc', model: 'Gemini Neon' }),
      'stdout',
      fixedDate,
    );
    assert.equal(init?.phase, 'starting');
    assert.match(init?.activity ?? '', /Session started \(Gemini Neon\)/);

    const toolUse = parseProgressLine(
      JSON.stringify({
        type: 'tool_use',
        tool_name: 'read_file',
        parameters: { Path: '/repo/src/App.tsx' },
      }),
      'stdout',
      fixedDate,
    );
    assert.equal(toolUse?.phase, 'tool_use');
    assert.match(toolUse?.activity ?? '', /read_file: \/repo\/src\/App\.tsx/);
    assert.match(toolUse?.logText ?? '', /🔧 read_file: \/repo\/src\/App\.tsx/);

    const toolResult = parseProgressLine(
      JSON.stringify({ type: 'tool_result', tool_name: 'read_file', status: 'success' }),
      'stdout',
      fixedDate,
    );
    assert.equal(toolResult?.phase, 'thinking');
    assert.match(toolResult?.logText ?? '', /📎 read_file \(success\)/);

    const userMsg = parseProgressLine(
      JSON.stringify({ type: 'message', role: 'user', content: 'echo prompt' }),
      'stdout',
      fixedDate,
    );
    assert.equal(userMsg, null);

    const result = parseProgressLine(
      JSON.stringify({
        type: 'result',
        status: 'success',
        result: 'Opened PR\nPR_URL: https://github.com/acme/ideas-board/pull/19',
        stats: { input_tokens: 500, output_tokens: 120 },
      }),
      'stdout',
      fixedDate,
    );
    assert.equal(result?.phase, 'completed');
    assert.match(result?.logText ?? '', /PR_URL: https:\/\/github\.com\/acme\/ideas-board\/pull\/19/);
    assert.match(result?.logText ?? '', /tokens: 500 in \/ 120 out/);
  });

  it('parses Claude-style assistant and user content blocks', () => {
    const assistantTool = parseProgressLine(
      JSON.stringify({
        type: 'assistant',
        message: {
          content: [
            { type: 'tool_use', name: 'Bash', input: { command: 'npm run build' } },
          ],
        },
      }),
      'stdout',
      fixedDate,
    );
    assert.equal(assistantTool?.phase, 'tool_use');
    assert.match(assistantTool?.activity ?? '', /Bash: npm run build/);

    const userToolResult = parseProgressLine(
      JSON.stringify({
        type: 'user',
        message: { content: [{ type: 'tool_result', is_error: false, content: 'ok' }] },
      }),
      'stdout',
      fixedDate,
    );
    assert.equal(userToolResult?.phase, 'thinking');
    assert.match(userToolResult?.logText ?? '', /Tool finished/);
  });

  it('falls back to plain text for non-JSON lines and stderr', () => {
    const plain = parseProgressLine('\x1b[36mBuilding project...\x1b[0m', 'stdout', fixedDate);
    assert.equal(plain?.isStructured, false);
    assert.equal(plain?.phase, 'running');
    assert.equal(plain?.activity, 'Building project...');
    assert.equal(plain?.logText, 'Building project...\n');

    const errLine = parseProgressLine('Warning: slow network', 'stderr', fixedDate);
    assert.equal(errLine?.isStructured, false);
    assert.match(errLine?.step ?? '', /⚠️ Warning: slow network/);
  });
});

describe('AgentProgressTracker', () => {
  it('reassembles split JSON chunks, tracks heartbeats, and preserves PR_URL for extractPrUrl', () => {
    const t0 = new Date('2026-12-28T10:00:00.000Z');
    const tracker = new AgentProgressTracker({
      pid: 777,
      mode: 'implement',
      command: 'agy -p',
      streamFormat: 'stream-json',
      initialLog: '🤖 Starting task...\n',
      now: t0,
    });

    const fullLine = JSON.stringify({
      type: 'tool_use',
      tool_name: 'run_command',
      parameters: { CommandLine: 'npm test' },
    });
    // Split mid-JSON across two chunks
    tracker.onChunk('stdout', fullLine.slice(0, 25), new Date('2026-12-28T10:00:02.000Z'));
    assert.equal(tracker.getSnapshot().eventCount, 0);

    tracker.onChunk('stdout', `${fullLine.slice(25)}\n`, new Date('2026-12-28T10:00:03.000Z'));
    assert.equal(tracker.getSnapshot().eventCount, 1);
    assert.equal(tracker.getSnapshot().phase, 'tool_use');
    assert.match(tracker.getSnapshot().currentActivity, /run_command: npm test/);

    // Silent for 130 seconds -> heartbeat warns possibly stuck
    tracker.onHeartbeat(new Date('2026-12-28T10:02:15.000Z'));
    assert.match(tracker.getCommentText(), /Still running — no output for 2m 12s/);
    assert.match(tracker.getCommentText(), /PID 777/);
    assert.match(tracker.getCommentText(), /may be stuck/);

    // Next real output clears heartbeat footer and emits PR_URL
    const resultLine = JSON.stringify({
      type: 'result',
      status: 'success',
      result: 'Done!\nPR_URL: https://github.com/acme/ideas-board/pull/88',
    });
    tracker.onChunk('stdout', resultLine, new Date('2026-12-28T10:02:20.000Z'));
    assert.doesNotMatch(tracker.getCommentText(), /may be stuck/);

    // Finalize flushes the trailing line without newline
    tracker.finalize('completed', 'Finished cleanly in 2m 20s', new Date('2026-12-28T10:02:20.000Z'));
    const snapshot = tracker.getSnapshot();
    assert.equal(snapshot.phase, 'completed');
    assert.equal(snapshot.finishedAt, '2026-12-28T10:02:20.000Z');

    const fakeCard: Card = {
      id: 'card_1',
      title: 'Test',
      description: '',
      column: 'pr_review',
      agentStatus: 'idle',
      agentProgress: snapshot,
      comments: [
        {
          id: 'cmt_1',
          author: 'agent',
          text: tracker.getCommentText(),
          createdAt: t0.toISOString(),
        },
      ],
      createdAt: t0.toISOString(),
      updatedAt: t0.toISOString(),
    };

    assert.equal(extractPrUrl(fakeCard), 'https://github.com/acme/ideas-board/pull/88');
  });

  it('caps recentSteps at 10 entries', () => {
    const tracker = new AgentProgressTracker({
      mode: 'implement',
      command: 'node test.js',
      streamFormat: 'text',
      initialLog: 'start\n',
    });
    for (let i = 1; i <= 15; i++) {
      tracker.onChunk('stdout', `Step ${i}\n`);
    }
    const steps = tracker.getSnapshot().recentSteps;
    assert.equal(steps.length, 10);
    assert.match(steps[0], /Step 6/);
    assert.match(steps[9], /Step 15/);
  });
});
