import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  parseInlineMarkdown,
  parseMarkdownBlocks,
  sanitizeUrl,
} from './markdown.js';

describe('sanitizeUrl', () => {
  it('allows relative paths and http/https URLs', () => {
    assert.equal(
      sanitizeUrl('/api/attachments/c1/shot.png'),
      '/api/attachments/c1/shot.png',
    );
    assert.equal(
      sanitizeUrl('https://example.com/a.png'),
      'https://example.com/a.png',
    );
    assert.equal(
      sanitizeUrl('http://localhost:4173/img.png'),
      'http://localhost:4173/img.png',
    );
  });

  it('rejects javascript:, data:, and protocol-relative URLs', () => {
    assert.equal(sanitizeUrl('javascript:alert(1)'), null);
    assert.equal(sanitizeUrl('data:text/html,<script>alert(1)</script>'), null);
    assert.equal(sanitizeUrl('//evil.example.com/a.png'), null);
    assert.equal(sanitizeUrl(''), null);
  });
});

describe('parseInlineMarkdown', () => {
  it('parses bold, italic, code, strike, links, and images', () => {
    const tokens = parseInlineMarkdown(
      'See **bold**, *italic*, `code`, ~~old~~, [docs](https://example.com), and ![ui](/api/attachments/c1/ui.png).',
    );
    assert.deepEqual(tokens, [
      { type: 'text', text: 'See ' },
      { type: 'strong', text: 'bold' },
      { type: 'text', text: ', ' },
      { type: 'em', text: 'italic' },
      { type: 'text', text: ', ' },
      { type: 'code', code: 'code' },
      { type: 'text', text: ', ' },
      { type: 'strike', text: 'old' },
      { type: 'text', text: ', ' },
      { type: 'link', text: 'docs', href: 'https://example.com' },
      { type: 'text', text: ', and ' },
      { type: 'image', alt: 'ui', src: '/api/attachments/c1/ui.png' },
      { type: 'text', text: '.' },
    ]);
  });

  it('neutralizes unsafe link and image URLs', () => {
    const tokens = parseInlineMarkdown(
      '[click](javascript:alert(1)) ![x](javascript:alert(2))',
    );
    assert.equal(
      tokens.some((t) => t.type === 'link' || t.type === 'image'),
      false,
    );
  });
});

describe('parseMarkdownBlocks', () => {
  it('parses headings, lists, code, mermaid, blockquote, table, and hr', () => {
    const md = [
      '# Implementation Plan',
      '',
      '## System Flow',
      '```mermaid',
      'flowchart LR',
      '  A[TODO] --> B[Plan Review]',
      '```',
      '',
      '- First item',
      '- Second item',
      '',
      '1. Step one',
      '2. Step two',
      '',
      '> Important note',
      '',
      '| File | Change |',
      '| --- | --- |',
      '| `plan.ts` | Add parser |',
      '',
      '```ts',
      'const x = 1;',
      '```',
      '',
      '---',
    ].join('\n');

    const blocks = parseMarkdownBlocks(md);
    assert.deepEqual(
      blocks.map((b) => b.type),
      [
        'heading',
        'heading',
        'mermaid',
        'list',
        'list',
        'blockquote',
        'table',
        'code',
        'hr',
      ],
    );
    assert.deepEqual(blocks[0], {
      type: 'heading',
      level: 1,
      text: 'Implementation Plan',
    });
    assert.deepEqual(blocks[2], {
      type: 'mermaid',
      code: 'flowchart LR\n  A[TODO] --> B[Plan Review]',
    });
    assert.deepEqual(blocks[3], {
      type: 'list',
      ordered: false,
      items: ['First item', 'Second item'],
    });
    assert.deepEqual(blocks[4], {
      type: 'list',
      ordered: true,
      items: ['Step one', 'Step two'],
    });
    assert.deepEqual(blocks[6], {
      type: 'table',
      headers: ['File', 'Change'],
      rows: [['`plan.ts`', 'Add parser']],
    });
    assert.deepEqual(blocks[7], {
      type: 'code',
      lang: 'ts',
      code: 'const x = 1;',
    });
  });
});
