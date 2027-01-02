import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { Card } from '../../shared/types.js';
import { extractPrUrl } from '../pr-sync/pr-sync.js';

import {
  AgentProgressTracker,
  buildAgentInvocation,
  parseProgressLine,
  stripAnsi,
  summarizeToolTarget,
} from './agent-progress.js';

describe('buildAgentInvocation', () => {
  it('injects --output-format stream-json before -p for agy print mode', () => {
    const inv = buildAgentInvocation('agy -p', 'Implement feature');
    assert.equal(inv.cmd, 'agy');
    assert.deepEqual(inv.args, [
      '--output-format',
      'stream-json',
      '-p',
      'Implement feature',
    ]);
    assert.equal(inv.streamFormat, 'stream-json');

    const fullPath = buildAgentInvocation(
      '/usr/local/bin/agy --model neon -p',
      'Prompt',
    );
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
    const textExplicit = buildAgentInvocation(
      'agy --output-format text -p',
      'Prompt',
    );
    assert.deepEqual(textExplicit.args, [
      '--output-format',
      'text',
      '-p',
      'Prompt',
    ]);
    assert.equal(textExplicit.streamFormat, 'text');

    const streamExplicit = buildAgentInvocation(
      'agy --output-format=stream-json -p',
      'Prompt',
    );
    assert.deepEqual(streamExplicit.args, [
      '--output-format=stream-json',
      '-p',
      'Prompt',
    ]);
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

  it('applies selected agentModel for supported CLIs without breaking generic commands', () => {
    const agyWithModel = buildAgentInvocation(
      'agy --dangerously-skip-permissions -p',
      'Implement feature',
      'gemini-4-neon-high',
    );
    assert.deepEqual(agyWithModel.args, [
      '--output-format',
      'stream-json',
      '--model',
      'gemini-4-neon-high',
      '--dangerously-skip-permissions',
      '-p',
      'Implement feature',
    ]);

    const agyOverride = buildAgentInvocation(
      'agy --model old-model -p',
      'Prompt',
      'claude-sonnet-5-5-high',
    );
    assert.deepEqual(agyOverride.args, [
      '--output-format',
      'stream-json',
      '--model',
      'claude-sonnet-5-5-high',
      '-p',
      'Prompt',
    ]);

    const agyOverrideEq = buildAgentInvocation(
      'agy --model=old-model -p',
      'Prompt',
      'gemini-4-carbon-high',
    );
    assert.deepEqual(agyOverrideEq.args, [
      '--output-format',
      'stream-json',
      '--model',
      'gemini-4-carbon-high',
      '-p',
      'Prompt',
    ]);

    const claudeWithModel = buildAgentInvocation(
      'claude -p',
      'Fix bug',
      'claude-opus-5-5-high',
    );
    assert.deepEqual(claudeWithModel.args, [
      '--output-format',
      'stream-json',
      '--verbose',
      '--model',
      'claude-opus-5-5-high',
      '-p',
      'Fix bug',
    ]);

    const llmWithModel = buildAgentInvocation('llm -m old', 'Prompt', 'gpt-4o');
    assert.deepEqual(llmWithModel.args, ['-m', 'gpt-4o', 'Prompt']);

    const ollamaWithModel = buildAgentInvocation(
      'ollama run',
      'Prompt',
      'qwen2.5-coder:7b',
    );
    assert.deepEqual(ollamaWithModel.args, [
      'run',
      'qwen2.5-coder:7b',
      'Prompt',
    ]);

    const ollamaReplace = buildAgentInvocation(
      'ollama run llama3.2',
      'Prompt',
      'qwen2.5-coder:7b',
    );
    assert.deepEqual(ollamaReplace.args, ['run', 'qwen2.5-coder:7b', 'Prompt']);

    // Generic node commands must not receive unexpected --model flags
    const nodeCmd = buildAgentInvocation(
      'node -e process.exit(0)',
      'Prompt',
      'gemini-4-neon-high',
    );
    assert.deepEqual(nodeCmd.args, ['-e', 'process.exit(0)', 'Prompt']);
  });
});

describe('stream-json and plain-text progress parser', () => {
  const fixedDate = new Date(2026, 11, 28, 10, 15, 30);

  it('strips ANSI escape sequences', () => {
    assert.equal(stripAnsi('\x1b[32mPASS\x1b[0m tests'), 'PASS tests');
  });

  it('summarizes tool parameters cleanly', () => {
    assert.equal(
      summarizeToolTarget({
        CommandLine: 'npm test',
        toolSummary: 'Run unit tests',
      }),
      'Run unit tests',
    );
    assert.equal(
      summarizeToolTarget({ Path: '/repo/server/agent.ts' }),
      '/repo/server/agent.ts',
    );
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
      JSON.stringify({
        type: 'tool_result',
        tool_name: 'read_file',
        status: 'success',
      }),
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
        result:
          'Opened PR\nPR_URL: https://github.com/acme/ideas-board/pull/19',
        stats: { input_tokens: 500, output_tokens: 120 },
      }),
      'stdout',
      fixedDate,
    );
    assert.equal(result?.phase, 'completed');
    assert.match(
      result?.logText ?? '',
      /PR_URL: https:\/\/github\.com\/acme\/ideas-board\/pull\/19/,
    );
    assert.match(result?.logText ?? '', /tokens: 500 in \/ 120 out/);
  });

  it('parses Claude-style assistant and user content blocks', () => {
    const assistantTool = parseProgressLine(
      JSON.stringify({
        type: 'assistant',
        message: {
          content: [
            {
              type: 'tool_use',
              name: 'Bash',
              input: { command: 'npm run build' },
            },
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
        message: {
          content: [{ type: 'tool_result', is_error: false, content: 'ok' }],
        },
      }),
      'stdout',
      fixedDate,
    );
    assert.equal(userToolResult?.phase, 'thinking');
    assert.match(userToolResult?.logText ?? '', /Tool finished/);
  });

  it('falls back to plain text for non-JSON lines and stderr', () => {
    const plain = parseProgressLine(
      '\x1b[36mBuilding project...\x1b[0m',
      'stdout',
      fixedDate,
    );
    assert.equal(plain?.isStructured, false);
    assert.equal(plain?.phase, 'running');
    assert.equal(plain?.activity, 'Building project...');
    assert.equal(plain?.logText, 'Building project...\n');

    const errLine = parseProgressLine(
      'Warning: slow network',
      'stderr',
      fixedDate,
    );
    assert.equal(errLine?.isStructured, false);
    assert.match(errLine?.step ?? '', /⚠️ Warning: slow network/);
  });

  it('formats step_update events into human-readable progress and skips noisy protocol events', () => {
    const withSteps = parseProgressLine(
      JSON.stringify({
        type: 'step_update',
        steps: [
          { title: 'Inspect codebase', status: 'done' },
          { title: 'Run unit tests', status: 'in_progress' },
          { title: 'Open PR', status: 'pending' },
        ],
      }),
      'stdout',
      fixedDate,
    );
    assert.equal(withSteps?.phase, 'running');
    assert.equal(withSteps?.activity, 'Working on: Run unit tests (1/3 done)');
    assert.match(
      withSteps?.step ?? '',
      /📋 Working on: Run unit tests \(1\/3 done\)/,
    );

    const emptyStepUpdate = parseProgressLine(
      JSON.stringify({ type: 'step_update' }),
      'stdout',
      fixedDate,
    );
    assert.equal(emptyStepUpdate?.activity, 'Updated progress');
    assert.doesNotMatch(emptyStepUpdate?.logText ?? '', /step_update/);

    const unknownSnake = parseProgressLine(
      JSON.stringify({ type: 'branch_sync_started', detail: 'origin/main' }),
      'stdout',
      fixedDate,
    );
    assert.equal(unknownSnake?.activity, 'Branch sync started: origin/main');

    assert.equal(
      parseProgressLine(
        JSON.stringify({ type: 'content_block_stop' }),
        'stdout',
        fixedDate,
      ),
      null,
    );
    assert.equal(
      parseProgressLine(JSON.stringify({ type: 'ping' }), 'stdout', fixedDate),
      null,
    );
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
    tracker.onChunk(
      'stdout',
      fullLine.slice(0, 25),
      new Date('2026-12-28T10:00:02.000Z'),
    );
    assert.equal(tracker.getSnapshot().eventCount, 0);

    tracker.onChunk(
      'stdout',
      `${fullLine.slice(25)}\n`,
      new Date('2026-12-28T10:00:03.000Z'),
    );
    assert.equal(tracker.getSnapshot().eventCount, 1);
    assert.equal(tracker.getSnapshot().phase, 'tool_use');
    assert.match(
      tracker.getSnapshot().currentActivity,
      /run_command: npm test/,
    );

    // Silent for 130 seconds -> heartbeat warns possibly stuck and is tagged [Server]
    tracker.onHeartbeat(new Date('2026-12-28T10:02:15.000Z'));
    assert.match(
      tracker.getCommentText(),
      /\[Server\] ⚠️ .*Still running — no output for 2m 12s/,
    );
    assert.match(tracker.getCommentText(), /PID 777/);
    assert.match(tracker.getCommentText(), /may be stuck/);

    // Reattach step is also tagged [Server]
    tracker.markReattached(new Date('2026-12-28T10:02:16.000Z'));
    assert.ok(
      tracker
        .getSnapshot()
        .recentSteps.some((s) =>
          s.includes('[Server] 🔄 Reattached after server reload'),
        ),
    );

    // Next real output clears heartbeat footer and emits PR_URL
    const resultLine = JSON.stringify({
      type: 'result',
      status: 'success',
      result: 'Done!\nPR_URL: https://github.com/acme/ideas-board/pull/88',
    });
    tracker.onChunk('stdout', resultLine, new Date('2026-12-28T10:02:20.000Z'));
    assert.doesNotMatch(tracker.getCommentText(), /may be stuck/);

    // Finalize flushes the trailing line without newline and tags completion step [Server]
    tracker.finalize(
      'completed',
      'Finished cleanly in 2m 20s',
      new Date('2026-12-28T10:02:20.000Z'),
    );
    const snapshot = tracker.getSnapshot();
    assert.equal(snapshot.phase, 'completed');
    assert.equal(snapshot.finishedAt, '2026-12-28T10:02:20.000Z');
    assert.match(snapshot.recentSteps[0], /\[Server\] 🚀/);
    assert.match(
      snapshot.recentSteps[snapshot.recentSteps.length - 1],
      /\[Server\] ✅ Finished cleanly in 2m 20s/,
    );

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

    assert.equal(
      extractPrUrl(fakeCard),
      'https://github.com/acme/ideas-board/pull/88',
    );
  });

  it('caps recentSteps at 10 entries', () => {
    const tracker = new AgentProgressTracker({
      mode: 'implement',
      command: 'node test.js',
      streamFormat: 'text',
      initialLog: 'start\n',
    });
    Array.from({ length: 15 }, (_, idx) => idx + 1).forEach((i) => {
      tracker.onChunk('stdout', `Step ${i}\n`);
    });
    const steps = tracker.getSnapshot().recentSteps;
    assert.equal(steps.length, 10);
    assert.match(steps[0], /Step 6/);
    assert.match(steps[9], /Step 15/);
  });

  it('preserves initialPrompt in snapshot when provided', () => {
    const tracker = new AgentProgressTracker({
      mode: 'implement',
      command: 'agy -p',
      streamFormat: 'stream-json',
      initialPrompt: 'Task Title: Demo\nTask Description:\nBuild feature X',
      initialLog: 'start\n',
    });
    assert.equal(
      tracker.getSnapshot().initialPrompt,
      'Task Title: Demo\nTask Description:\nBuild feature X',
    );

    const withoutPrompt = new AgentProgressTracker({
      mode: 'implement',
      command: 'agy -p',
      streamFormat: 'text',
      initialLog: 'start\n',
    });
    assert.equal(withoutPrompt.getSnapshot().initialPrompt, undefined);
  });

  it('ignores bare reference PR URLs in ignoredPrUrls while still detecting newly created PR URLs', () => {
    const tracker = new AgentProgressTracker({
      mode: 'implement',
      command: 'agy -p',
      streamFormat: 'text',
      initialLog: 'start\n',
      ignoredPrUrls: ['https://github.com/acme/repo/pull/42'],
    });

    tracker.onChunk(
      'stdout',
      'Inspecting reference PR https://github.com/acme/repo/pull/42/files for context...\n',
    );
    assert.equal(tracker.getDetectedPrUrl(), undefined);
    assert.equal(tracker.getDetectedExplicitPrUrl(), undefined);

    tracker.onChunk(
      'stdout',
      'Created new PR https://github.com/acme/repo/pull/99 based on https://github.com/acme/repo/pull/42\n',
    );
    assert.equal(
      tracker.getDetectedPrUrl(),
      'https://github.com/acme/repo/pull/99',
    );
    assert.equal(tracker.getDetectedExplicitPrUrl(), undefined);
  });

  it('parses agy event-keyed stream-json envelopes without spamming Updated progress and captures finalResultText', () => {
    const t0 = new Date('2026-01-01T12:14:26.000Z');
    const tracker = new AgentProgressTracker({
      mode: 'plan',
      command: 'agy --dangerously-skip-permissions -p',
      streamFormat: 'stream-json',
      initialLog: 'Drafting plan...\n',
      now: t0,
    });

    const lines = [
      JSON.stringify({
        event: 'init',
        conversation_id: 'conv-1',
        init: { cwd: '/repo', tools: ['read_file'], permission_mode: 'auto' },
      }),
      JSON.stringify({
        event: 'step_update',
        step_update: { step_index: 0, state: 'DONE', step_type: 'user_input' },
      }),
      JSON.stringify({
        event: 'step_update',
        step_update: {
          step_index: 1,
          state: 'ACTIVE',
          step_type: 'agent_response',
          thinking_delta: 'Checking files...',
        },
      }),
      JSON.stringify({
        event: 'step_update',
        step_update: {
          step_index: 2,
          state: 'ACTIVE',
          step_type: 'tool_use',
          tool_name: 'read_file',
          parameters: { Path: 'src/server/agent/run-finalizer.ts' },
        },
      }),
      JSON.stringify({
        event: 'step_update',
        step_update: {
          step_index: 2,
          state: 'DONE',
          step_type: 'tool_use',
          tool_name: 'read_file',
        },
      }),
      JSON.stringify({
        event: 'step_update',
        step_update: {
          step_index: 3,
          state: 'ACTIVE',
          step_type: 'agent_response',
          text_delta: '# Implementation Plan\n\n',
        },
      }),
      JSON.stringify({
        event: 'step_update',
        step_update: {
          step_index: 3,
          state: 'DONE',
          step_type: 'agent_response',
          text_delta: '1. Parse agy events\n',
          duration_seconds: 2.5,
        },
      }),
      JSON.stringify({
        event: 'step_update',
        step_update: {
          step_index: 3,
          state: 'DONE',
          step_type: 'agent_response',
        },
      }),
      JSON.stringify({
        event: 'result',
        result: {
          conversation_id: 'conv-1',
          status: 'SUCCESS',
          response: '# Implementation Plan\n\n1. Parse agy events\n',
          duration_seconds: 3.1,
          usage: { input_tokens: 1200, output_tokens: 45 },
        },
      }),
    ];

    tracker.onChunk('stdout', `${lines.join('\n')}\n`, t0);
    tracker.flush(t0);

    const comment = tracker.getCommentText();
    assert.match(comment, /🚀 Session started/);
    assert.match(
      comment,
      /🔧 read_file: src\/server\/agent\/run-finalizer\.ts/,
    );
    assert.match(comment, /📎 read_file \(done\)/);
    assert.match(comment, /# Implementation Plan/);
    assert.match(comment, /1\. Parse agy events/);
    assert.match(
      comment,
      /📊 Result: success \(tokens: 1200 in \/ 45 out, 3\.1s\)/,
    );
    assert.doesNotMatch(comment, /Updated progress/);
    assert.equal(
      tracker.getFinalResultText(),
      '# Implementation Plan\n\n1. Parse agy events',
    );
  });

  it('parses agy event-keyed error envelopes cleanly', () => {
    const t0 = new Date('2026-01-01T12:14:26.000Z');
    const errEvent = parseProgressLine(
      JSON.stringify({ event: 'error', error: { message: 'Quota exceeded' } }),
      'stdout',
      t0,
    );
    assert.equal(errEvent?.phase, 'error');
    assert.match(errEvent?.activity ?? '', /Error: Quota exceeded/);
    assert.match(errEvent?.logText ?? '', /❌ Error: Quota exceeded/);
  });
});
