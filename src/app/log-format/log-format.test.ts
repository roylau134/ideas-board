import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  collapseConsecutiveLogEntries,
  formatReadableActivity,
  formatReadableLogLine,
  parseReadableLogBlock,
} from './log-format.js';

describe('formatReadableLogLine', () => {
  it('turns legacy step_update lines into plain English', () => {
    const entry = formatReadableLogLine('[17:00:08] • step_update');
    assert.deepEqual(entry, {
      timestamp: '17:00:08',
      icon: '📋',
      text: 'Updated progress',
      raw: '[17:00:08] • step_update',
      kind: 'progress',
      source: 'llm',
    });

    const meaningful = formatReadableLogLine(
      '[11:08:49] 📋 Working on: Run tests (1/3 done)',
    );
    assert.deepEqual(meaningful, {
      timestamp: '11:08:49',
      icon: '📋',
      text: 'Working on: Run tests (1/3 done)',
      raw: '[11:08:49] 📋 Working on: Run tests (1/3 done)',
      kind: 'progress',
      source: 'llm',
    });
  });

  it('humanizes snake_case bullet events with details', () => {
    const entry = formatReadableLogLine(
      '[17:00:09] • branch_sync_started: origin/main',
    );
    assert.equal(entry?.timestamp, '17:00:09');
    assert.equal(entry?.text, 'Branch sync started: origin/main');
    assert.equal(entry?.kind, 'progress');
  });

  it('translates technical tool_use and tool_result lines into friendly descriptions', () => {
    const readTool = formatReadableLogLine(
      '[17:00:10] 🔧 read_file: /Users/roy/git/ideas-board/src/app/App.tsx',
    );
    assert.equal(readTool?.timestamp, '17:00:10');
    assert.equal(readTool?.icon, '📖');
    assert.equal(readTool?.text, 'Reading file: app/App.tsx');
    assert.equal(readTool?.kind, 'tool');

    const cmdTool = formatReadableLogLine(
      '[17:00:11] 🔧 run_command: npm test',
    );
    assert.equal(cmdTool?.icon, '⚙️');
    assert.equal(cmdTool?.text, 'Running command: npm test');

    const doneTool = formatReadableLogLine('[17:00:12] 📎 read_file (success)');
    assert.equal(doneTool?.icon, '✓');
    assert.equal(doneTool?.text, 'Read file');
    assert.equal(doneTool?.kind, 'tool_done');

    const failedTool = formatReadableLogLine(
      '[17:00:13] ⚠️ run_command (failed)',
    );
    assert.equal(failedTool?.icon, '⚠️');
    assert.equal(failedTool?.text, 'Running command failed');
    assert.equal(failedTool?.kind, 'warning');
  });

  it('humanizes result summaries and preserves plain text lines', () => {
    const result = formatReadableLogLine(
      '[17:01:00] 📊 Result: success (tokens: 500 in / 120 out, 4.2s)',
    );
    assert.equal(
      result?.text,
      'Finished successfully (tokens: 500 in / 120 out, 4.2s)',
    );
    assert.equal(result?.kind, 'result');

    const plain = formatReadableLogLine(
      'PR_URL: https://github.com/acme/ideas-board/pull/42',
    );
    assert.equal(plain?.timestamp, undefined);
    assert.equal(
      plain?.text,
      'PR_URL: https://github.com/acme/ideas-board/pull/42',
    );
    assert.equal(plain?.kind, 'text');
  });

  it('classifies [Server]-tagged and legacy server lines as server while keeping LLM lines as llm', () => {
    const taggedLeading = formatReadableLogLine(
      '[Server] 🤖 Starting implementation in `/repo`...',
    );
    assert.equal(taggedLeading?.source, 'server');
    assert.equal(taggedLeading?.kind, 'start');
    assert.equal(taggedLeading?.icon, '🤖');
    assert.equal(taggedLeading?.text, 'Starting implementation in /repo...');

    const taggedPostTs = formatReadableLogLine(
      '[17:00:00] [Server] 🚀 Starting task using agy -p...',
    );
    assert.equal(taggedPostTs?.source, 'server');
    assert.equal(taggedPostTs?.timestamp, '17:00:00');
    assert.equal(taggedPostTs?.kind, 'start');

    const legacyHeartbeat = formatReadableLogLine(
      '⏳ [17:00:15] Still running (elapsed 15s)',
    );
    assert.equal(legacyHeartbeat?.source, 'server');
    assert.equal(legacyHeartbeat?.kind, 'progress');

    const legacyReattach = formatReadableLogLine(
      '[17:00:20] 🔄 Reattached after server reload',
    );
    assert.equal(legacyReattach?.source, 'server');

    const llmTool = formatReadableLogLine(
      '[17:00:21] 🔧 read_file: src/app/App.tsx',
    );
    assert.equal(llmTool?.source, 'llm');
  });
});

describe('formatReadableActivity and parseReadableLogBlock', () => {
  it('humanizes current activity strings', () => {
    assert.equal(formatReadableActivity('step_update'), 'Updating progress...');
    assert.equal(
      formatReadableActivity('Running read_file: /repo/src/app/App.tsx'),
      'Reading file: app/App.tsx',
    );
    assert.equal(formatReadableActivity('status_changed'), 'Status changed');
  });

  it('parses multiline logs, drops blank lines, and stacks consecutive identical entries', () => {
    const entries = parseReadableLogBlock(
      [
        '[17:00:08] • step_update',
        '[17:00:09] 📋 Updated progress',
        '[17:00:10] 📋 Updated progress',
        '',
        '[17:00:11] 🔧 edit_file: /repo/src/app/App.tsx',
        '[17:00:12] 📋 Updated progress',
        'Done!',
        'Done!',
      ].join('\n'),
    );
    assert.equal(entries.length, 5);
    assert.equal(entries[0].text, 'Updated progress');
    assert.equal(entries[0].timestamp, '17:00:10');
    assert.equal(entries[0].count, 3);
    assert.equal(entries[1].text, 'Editing file: app/App.tsx');
    assert.equal(entries[1].count, undefined);
    assert.equal(entries[2].text, 'Updated progress');
    assert.equal(entries[2].count, undefined);
    assert.equal(entries[3].text, 'Done!');
    assert.equal(entries[4].text, 'Done!');
  });

  it('collapseConsecutiveLogEntries sums pre-existing counts and does not collapse across different sources', () => {
    const collapsed = collapseConsecutiveLogEntries([
      {
        timestamp: '12:00:01',
        icon: '📋',
        text: 'Updated progress',
        raw: 'a',
        kind: 'progress',
        source: 'llm',
        count: 2,
      },
      {
        timestamp: '12:00:02',
        icon: '📋',
        text: 'Updated progress',
        raw: 'b',
        kind: 'progress',
        source: 'llm',
      },
      {
        timestamp: '12:00:03',
        icon: '📋',
        text: 'Updated progress',
        raw: 'c',
        kind: 'progress',
        source: 'server',
      },
    ]);
    assert.equal(collapsed.length, 2);
    assert.equal(collapsed[0].count, 3);
    assert.equal(collapsed[0].timestamp, '12:00:02');
    assert.equal(collapsed[0].source, 'llm');
    assert.equal(collapsed[1].source, 'server');
    assert.equal(collapsed[1].count, undefined);
  });
});
