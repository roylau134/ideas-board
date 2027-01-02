import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { Comment } from '../../shared/types';

import {
  filterComments,
  getCommentCounts,
  isStructuredLogLine,
  segmentAgentComment,
} from './comment-format';

describe('isStructuredLogLine', () => {
  it('recognizes timestamped, [Server]-prefixed, and icon-prefixed agent log lines', () => {
    assert.equal(isStructuredLogLine('[17:00:08] • step_update'), true);
    assert.equal(
      isStructuredLogLine('[17:00:09] 🔧 read_file: src/app/App.tsx'),
      true,
    );
    assert.equal(
      isStructuredLogLine('[Server] 🤖 Starting task in `/repo`...'),
      true,
    );
    assert.equal(isStructuredLogLine('🤖 Starting task in `/repo`...'), true);
    assert.equal(isStructuredLogLine('🚀 Session started'), true);
    assert.equal(isStructuredLogLine('✅ Completed successfully'), true);
  });

  it('does not treat markdown lines as structured log lines', () => {
    assert.equal(isStructuredLogLine('## Summary'), false);
    assert.equal(isStructuredLogLine('- Added 2-column layout'), false);
    assert.equal(isStructuredLogLine('**Bold** and `inline code`'), false);
    assert.equal(isStructuredLogLine(''), false);
  });
});

describe('segmentAgentComment', () => {
  it('keeps pure agent log blocks as a single log segment and stacks consecutive identical lines', () => {
    const text = [
      '[17:00:07] 🚀 Session started (Gemini Neon)',
      '[17:00:08] • step_update',
      '[17:00:09] 📋 Updated progress',
      '[17:00:10] 📋 Updated progress',
      '[17:00:11] 🔧 read_file: /repo/src/app/App.tsx',
      '[17:00:20] 📊 Result: success',
    ].join('\n');

    const segments = segmentAgentComment(text);
    assert.equal(segments.length, 1);
    assert.equal(segments[0].type, 'log');
    if (segments[0].type === 'log') {
      assert.equal(segments[0].entries.length, 4);
      assert.equal(segments[0].entries[1].text, 'Updated progress');
      assert.equal(segments[0].entries[1].timestamp, '17:00:10');
      assert.equal(segments[0].entries[1].count, 3);
      assert.equal(segments[0].entries[2].text, 'Reading file: app/App.tsx');
    }
  });

  it('keeps pure markdown output as a single markdown segment', () => {
    const text = [
      '## Implementation Summary',
      '',
      '- Updated `CardModal.tsx` to use a 2-column layout',
      '- Rendered **Markdown** comments cleanly',
      '',
      '```ts',
      'const mode = "jira";',
      '```',
    ].join('\n');

    const segments = segmentAgentComment(text);
    assert.equal(segments.length, 1);
    assert.equal(segments[0].type, 'markdown');
    if (segments[0].type === 'markdown') {
      assert.match(segments[0].content, /## Implementation Summary/);
      assert.match(segments[0].content, /const mode = "jira";/);
    }
  });

  it('splits mixed log lines and markdown into separate segments and respects code fences', () => {
    const text = [
      '[17:00:07] 🚀 Session started',
      '[17:00:09] 🔧 run_command: npm test',
      '',
      '### Result',
      'All tests passed:',
      '```text',
      '[17:00:10] 🔧 inside code fence should stay markdown',
      '```',
      '[17:00:12] ✅ Done',
    ].join('\n');

    const segments = segmentAgentComment(text);
    assert.equal(segments.length, 3);
    assert.equal(segments[0].type, 'log');
    assert.equal(segments[1].type, 'markdown');
    assert.equal(segments[2].type, 'log');
    if (segments[1].type === 'markdown') {
      assert.match(
        segments[1].content,
        /inside code fence should stay markdown/,
      );
    }
  });
});

describe('filterComments and getCommentCounts', () => {
  const sample: Comment[] = [
    {
      id: '1',
      author: 'user',
      text: 'Please update layout',
      createdAt: '2026-01-01T00:00:00Z',
    },
    {
      id: '2',
      author: 'agent',
      text: '## Done',
      createdAt: '2026-01-01T00:01:00Z',
    },
    {
      id: '3',
      author: 'agent',
      text: '[12:00:00] ✅ Passed',
      createdAt: '2026-01-01T00:02:00Z',
    },
    {
      id: '4',
      author: 'system',
      text: '✅ PR #12 is merged.',
      createdAt: '2026-01-01T00:03:00Z',
    },
  ];

  it('counts and filters comments by author including system', () => {
    assert.deepEqual(getCommentCounts(sample), {
      all: 4,
      user: 1,
      agent: 2,
      system: 1,
    });
    assert.equal(filterComments(sample, 'all').length, 4);
    assert.deepEqual(
      filterComments(sample, 'user').map((c) => c.id),
      ['1'],
    );
    assert.deepEqual(
      filterComments(sample, 'agent').map((c) => c.id),
      ['2', '3'],
    );
    assert.deepEqual(
      filterComments(sample, 'system').map((c) => c.id),
      ['4'],
    );
  });
});
