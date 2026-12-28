import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { formatElapsed } from '../src/progress.js';
import {
  MAX_LOG_LENGTH,
  resolveAgentArgs,
  StreamProgressParser,
  summarizeActivityLine,
} from './progress.js';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ideas-board-progress-test-'));
process.env.IDEAS_BOARD_DATA_FILE = path.join(tempDir, 'state.json');

const { store } = await import('./store.js');
const { runAgentForCard } = await import('./agent.js');

after(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('resolveAgentArgs', () => {
  it('injects --output-format stream-json for agy print mode', () => {
    const res = resolveAgentArgs('agy', ['-p']);
    assert.deepEqual(res, {
      args: ['-p', '--output-format', 'stream-json'],
      isStreamJson: true,
    });

    const absRes = resolveAgentArgs('/usr/local/bin/agy', ['--print', '--model', 'gemini-3.7-flash']);
    assert.deepEqual(absRes, {
      args: ['--print', '--model', 'gemini-3.7-flash', '--output-format', 'stream-json'],
      isStreamJson: true,
    });
  });

  it('respects explicit --output-format without duplicating it', () => {
    assert.deepEqual(resolveAgentArgs('agy', ['-p', '--output-format', 'stream-json']), {
      args: ['-p', '--output-format', 'stream-json'],
      isStreamJson: true,
    });
    assert.deepEqual(resolveAgentArgs('agy', ['-p', '--output-format=stream-json']), {
      args: ['-p', '--output-format=stream-json'],
      isStreamJson: true,
    });
    assert.deepEqual(resolveAgentArgs('agy', ['-p', '--output-format', 'text']), {
      args: ['-p', '--output-format', 'text'],
      isStreamJson: false,
    });
    assert.deepEqual(resolveAgentArgs('agy', ['-p', '--output-format=json']), {
      args: ['-p', '--output-format=json'],
      isStreamJson: false,
    });
  });

  it('leaves non-agy and non-print commands untouched', () => {
    assert.deepEqual(resolveAgentArgs('node', ['-e', 'process.exit(0)']), {
      args: ['-e', 'process.exit(0)'],
      isStreamJson: false,
    });
    assert.deepEqual(resolveAgentArgs('agy', []), {
      args: [],
      isStreamJson: false,
    });
  });
});

describe('StreamProgressParser', () => {
  it('parses init, tool, agent_response, subagent, and result stream-json events', () => {
    const parser = new StreamProgressParser({ isStreamJson: true });

    const lines = [
      JSON.stringify({
        event: 'init',
        conversation_id: 'conv-123',
        init: { model: 'gemini-3.7-flash-high' },
      }),
      JSON.stringify({
        event: 'step_update',
        step_update: {
          step_index: 1,
          step_type: 'agent_response',
          thinking_delta: 'planning...',
        },
      }),
      JSON.stringify({
        event: 'step_update',
        step_update: {
          step_index: 2,
          state: 'ACTIVE',
          step_type: 'tool',
          tool_name: 'read_file',
          tool_info: {
            name: 'read_file',
            parameters: { Path: '/Users/roy/git/ideas-board/src/App.tsx' },
          },
        },
      }),
      // Duplicate step_index with DONE state should not duplicate tool line in log
      JSON.stringify({
        event: 'step_update',
        step_update: {
          step_index: 2,
          state: 'DONE',
          step_type: 'tool',
          tool_name: 'read_file',
          tool_info: {
            name: 'read_file',
            parameters: { Path: '/Users/roy/git/ideas-board/src/App.tsx' },
            error: 'permission denied',
          },
        },
      }),
      JSON.stringify({
        event: 'step_update',
        step_update: {
          step_index: 3,
          step_type: 'subagent',
          role: 'Codebase Researcher',
        },
      }),
      JSON.stringify({
        event: 'step_update',
        step_update: {
          step_index: 4,
          step_type: 'agent_response',
          text_delta: 'Hello ',
        },
      }),
      JSON.stringify({
        event: 'step_update',
        step_update: {
          step_index: 4,
          step_type: 'agent_response',
          text_delta: 'world!\nDone editing.',
        },
      }),
      JSON.stringify({
        event: 'result',
        result: {
          status: 'SUCCESS',
          response: 'Should not duplicate streamed response',
          usage: { input_tokens: 100, output_tokens: 20, total_tokens: 120 },
        },
      }),
    ];

    for (const line of lines) {
      parser.pushStdout(line + '\n');
    }

    const snap = parser.getSnapshot();
    assert.equal(snap.model, 'gemini-3.7-flash-high');
    assert.equal(snap.conversationId, 'conv-123');
    assert.equal(snap.activity, 'Finishing up...');

    assert.match(snap.log, /Model: gemini-3\.7-flash-high/);
    assert.equal(snap.log.match(/🔧 read_file: src\/App\.tsx/g)?.length, 1);
    assert.match(snap.log, /error: permission denied/);
    assert.match(snap.log, /🤝 Subagent: Codebase Researcher/);
    assert.match(snap.log, /Hello world!\nDone editing\./);
    assert.doesNotMatch(snap.log, /Should not duplicate/);
    assert.match(snap.log, /Tokens used: 120 \(in: 100, out: 20\)/);
  });

  it('handles NDJSON lines split across chunks and flush()', () => {
    const parser = new StreamProgressParser({ isStreamJson: true });
    const full = JSON.stringify({
      event: 'step_update',
      step_update: { step_type: 'agent_response', text_delta: 'Split chunk works!' },
    });
    const mid = Math.floor(full.length / 2);

    assert.equal(parser.pushStdout(full.slice(0, mid)), false);
    assert.equal(parser.pushStdout(full.slice(mid)), false);
    assert.equal(parser.flush(), true);

    const snap = parser.getSnapshot();
    assert.equal(snap.activity, 'Split chunk works!');
    assert.match(snap.log, /Split chunk works!/);
  });

  it('uses result.response when no text_delta events arrived and reports ERROR status', () => {
    const parser = new StreamProgressParser({ isStreamJson: true });
    parser.pushStdout(
      JSON.stringify({
        event: 'result',
        result: { status: 'ERROR', error: 'Quota exceeded', response: 'Partial reply' },
      }) + '\n',
    );

    const snap = parser.getSnapshot();
    assert.equal(snap.activity, 'Quota exceeded');
    assert.match(snap.log, /Partial reply/);
    assert.match(snap.log, /❌ Quota exceeded/);
  });

  it('falls back cleanly for non-JSON lines and stderr output', () => {
    const parser = new StreamProgressParser({ isStreamJson: true });
    parser.pushStdout('Plain warning line\n');
    assert.equal(parser.getSnapshot().activity, 'Plain warning line');
    assert.match(parser.getSnapshot().log, /Plain warning line/);

    parser.pushStderr('error: something went wrong\n');
    assert.equal(parser.getSnapshot().activity, 'error: something went wrong');
    assert.match(parser.getSnapshot().log, /error: something went wrong/);
  });

  it('handles raw non-stream-json mode and truncates long logs', () => {
    const parser = new StreamProgressParser({ isStreamJson: false });
    parser.pushStdout('first line\nsecond line\n');
    assert.equal(parser.getSnapshot().activity, 'second line');

    const huge = 'x'.repeat(MAX_LOG_LENGTH + 500);
    parser.pushStdout(huge);
    const snap = parser.getSnapshot();
    assert.ok(snap.log.startsWith('...(truncated)\n'));
    assert.ok(snap.log.length < MAX_LOG_LENGTH);
  });
});

describe('summarizeActivityLine & formatElapsed', () => {
  it('normalizes whitespace and truncates long lines', () => {
    assert.equal(summarizeActivityLine('  hello   \n  world  '), 'hello world');
    const long = 'a'.repeat(120);
    const summarized = summarizeActivityLine(long, 20);
    assert.equal(summarized.length, 20);
    assert.ok(summarized.endsWith('…'));
  });

  it('formats elapsed durations cleanly', () => {
    const start = '2026-12-28T00:00:00.000Z';
    const startMs = Date.parse(start);
    assert.equal(formatElapsed(start, startMs + 9_000), '9s');
    assert.equal(formatElapsed(start, startMs + 65_000), '1m 05s');
    assert.equal(formatElapsed(start, startMs + 3_720_000), '1h 02m');
    assert.equal(formatElapsed('not-a-date', startMs), '0s');
  });
});

describe('runAgentForCard live progress integration', () => {
  it('exposes live agentProgress while running and clears it on exit', async () => {
    const scriptPath = path.join(tempDir, 'fake-stream-agent.mjs');
    fs.writeFileSync(
      scriptPath,
      [
        `console.log(JSON.stringify({ event: 'init', conversation_id: 'c1', init: { model: 'test-model' } }));`,
        `console.log(JSON.stringify({ event: 'step_update', step_update: { step_index: 1, step_type: 'tool', tool_name: 'run_command', tool_info: { parameters: { CommandLine: 'npm test' } } } }));`,
        `setTimeout(() => {`,
        `  console.log(JSON.stringify({ event: 'step_update', step_update: { step_index: 2, step_type: 'agent_response', text_delta: 'All tests passed!' } }));`,
        `  console.log(JSON.stringify({ event: 'result', result: { status: 'SUCCESS', usage: { total_tokens: 42 } } }));`,
        `}, 250);`,
      ].join('\n'),
      'utf8',
    );

    store.updateConfig({
      repoPath: tempDir,
      repoPrompt: '',
      agentCommand: `node ${scriptPath} --output-format stream-json`,
      autoPickDelaySec: 5,
    });

    const card = store.createCard({ title: 'Stream test card', column: 'todo' });
    let sawRunningModel = '';
    let sawRunningActivity = '';
    let sawRunningLog = '';

    const unsubscribe = store.subscribe((state) => {
      const current = state.cards.find((c) => c.id === card.id);
      if (current?.agentStatus === 'running' && current.agentProgress?.model) {
        sawRunningModel = current.agentProgress.model;
        sawRunningActivity = current.agentProgress.activity;
        sawRunningLog = current.agentProgress.log;
      }
    });

    try {
      await runAgentForCard(card.id);
    } finally {
      unsubscribe();
    }

    assert.equal(sawRunningModel, 'test-model');
    assert.match(sawRunningActivity, /run_command: npm test|All tests passed!|Finishing up/);
    assert.match(sawRunningLog, /🔧 run_command: npm test/);

    const finished = store.getCard(card.id);
    assert.equal(finished?.column, 'pr_review');
    assert.equal(finished?.agentStatus, 'idle');
    assert.equal(finished?.agentProgress, undefined);
    const agentLogComment = finished?.comments.find((c) => c.text.includes('Starting task'));
    assert.ok(agentLogComment);
    assert.match(agentLogComment.text, /Model: test-model/);
    assert.match(agentLogComment.text, /All tests passed!/);
    assert.match(agentLogComment.text, /Tokens used: 42/);
  });
});
