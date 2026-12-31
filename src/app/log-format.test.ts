import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  formatReadableActivity,
  formatReadableLogLine,
  parseReadableLogBlock,
} from './log-format.js';

describe('formatReadableLogLine', () => {
  it('ignores generic Updated progress and legacy step_update spam lines', () => {
    assert.equal(formatReadableLogLine('[17:00:08] • step_update'), null);
    assert.equal(formatReadableLogLine('[11:08:48] 📋 Updated progress'), null);
    assert.equal(formatReadableLogLine('📋 Updated progress'), null);

    const meaningful = formatReadableLogLine('[11:08:49] 📋 Working on: Run tests (1/3 done)');
    assert.deepEqual(meaningful, {
      timestamp: '11:08:49',
      icon: '📋',
      text: 'Working on: Run tests (1/3 done)',
      raw: '[11:08:49] 📋 Working on: Run tests (1/3 done)',
      kind: 'progress',
    });
  });

  it('humanizes snake_case bullet events with details', () => {
    const entry = formatReadableLogLine('[17:00:09] • branch_sync_started: origin/main');
    assert.equal(entry?.timestamp, '17:00:09');
    assert.equal(entry?.text, 'Branch sync started: origin/main');
    assert.equal(entry?.kind, 'progress');
  });

  it('translates technical tool_use and tool_result lines into friendly descriptions', () => {
    const readTool = formatReadableLogLine('[17:00:10] 🔧 read_file: /Users/roy/git/ideas-board/src/app/App.tsx');
    assert.equal(readTool?.timestamp, '17:00:10');
    assert.equal(readTool?.icon, '📖');
    assert.equal(readTool?.text, 'Reading file: app/App.tsx');
    assert.equal(readTool?.kind, 'tool');

    const cmdTool = formatReadableLogLine('[17:00:11] 🔧 run_command: npm test');
    assert.equal(cmdTool?.icon, '⚙️');
    assert.equal(cmdTool?.text, 'Running command: npm test');

    const doneTool = formatReadableLogLine('[17:00:12] 📎 read_file (success)');
    assert.equal(doneTool?.icon, '✓');
    assert.equal(doneTool?.text, 'Read file');
    assert.equal(doneTool?.kind, 'tool_done');

    const failedTool = formatReadableLogLine('[17:00:13] ⚠️ run_command (failed)');
    assert.equal(failedTool?.icon, '⚠️');
    assert.equal(failedTool?.text, 'Running command failed');
    assert.equal(failedTool?.kind, 'warning');
  });

  it('humanizes result summaries and preserves plain text lines', () => {
    const result = formatReadableLogLine('[17:01:00] 📊 Result: success (tokens: 500 in / 120 out, 4.2s)');
    assert.equal(result?.text, 'Finished successfully (tokens: 500 in / 120 out, 4.2s)');
    assert.equal(result?.kind, 'result');

    const plain = formatReadableLogLine('PR_URL: https://github.com/acme/ideas-board/pull/42');
    assert.equal(plain?.timestamp, undefined);
    assert.equal(plain?.text, 'PR_URL: https://github.com/acme/ideas-board/pull/42');
    assert.equal(plain?.kind, 'text');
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

  it('parses multiline logs and drops blank and Updated progress spam lines', () => {
    const entries = parseReadableLogBlock(
      '[17:00:08] • step_update\n[11:08:48] 📋 Updated progress\n\n[17:00:09] 🔧 edit_file: /repo/src/app/App.tsx\nDone!',
    );
    assert.equal(entries.length, 2);
    assert.equal(entries[0].text, 'Editing file: app/App.tsx');
    assert.equal(entries[1].text, 'Done!');
  });
});
