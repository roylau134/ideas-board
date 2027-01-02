import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  canDraftPlanForCard,
  extractPlanFromOutput,
  isCardAwaitingPlanApproval,
  normalizePlanContent,
} from './plan.js';

describe('normalizePlanContent', () => {
  it('decodes JSON-escaped single-line plans including unicode escapes and Mermaid \\\\n labels', () => {
    const escaped =
      '\\n# Implementation Plan — IDEA-52: Plan Review Usability \\u0026 Plan-First Workflow\\n\\n## 1. System Flow\\n\\n```mermaid\\nflowchart TD\\n    A[\\"Start\\"] --\\u003e B{\\"Check\\\\nToggle\\"}\\n```\\n';
    const normalized = normalizePlanContent(escaped);

    assert.equal(
      normalized,
      [
        '# Implementation Plan — IDEA-52: Plan Review Usability & Plan-First Workflow',
        '',
        '## 1. System Flow',
        '',
        '```mermaid',
        'flowchart TD',
        '    A["Start"] --> B{"Check\\nToggle"}',
        '```',
      ].join('\n'),
    );
  });

  it('falls back to regex unescaping when a JSON-escaped plan has an unescaped quote', () => {
    const malformed =
      '\\n## Plan \\u0026 Notes\\n- Say "hello" --\\u003e world\\n';
    assert.equal(
      normalizePlanContent(malformed),
      '## Plan & Notes\n- Say "hello" --> world',
    );
  });

  it('leaves normal multi-line Markdown untouched even when it mentions literal \\n', () => {
    const markdown =
      '## Parsing\n- Split lines on `\\n` characters.\n- Keep `\\u0026` in code.';
    assert.equal(normalizePlanContent(markdown), markdown);
  });
});

describe('extractPlanFromOutput', () => {
  it('extracts content between PLAN_START and PLAN_END markers', () => {
    const raw = [
      'Inspecting repository...',
      'PLAN_START',
      '## Implementation Plan',
      '1. Add Plan Review column',
      '2. Add approve-plan API',
      'PLAN_END',
      'Done.',
    ].join('\n');

    assert.equal(
      extractPlanFromOutput(raw),
      '## Implementation Plan\n1. Add Plan Review column\n2. Add approve-plan API',
    );
  });

  it('extracts and unescapes a plan from raw stream-json NDJSON output', () => {
    const rawJsonLine =
      '{"type":"assistant","message":{"content":[{"type":"text","text":"PLAN_START\\n# Plan \\u0026 Design\\n\\n- Step 1 --\\u003e Step 2\\nPLAN_END"}]}}';
    assert.equal(
      extractPlanFromOutput(rawJsonLine),
      '# Plan & Design\n\n- Step 1 --> Step 2',
    );
  });

  it('falls back to cleaned output when markers are absent and strips ANSI codes', () => {
    const raw = '\x1b[32mStep 1: Update types\x1b[0m\r\nStep 2: Add tests';
    assert.equal(
      extractPlanFromOutput(raw),
      'Step 1: Update types\nStep 2: Add tests',
    );
  });

  it('returns fallback text when output is empty', () => {
    assert.match(
      extractPlanFromOutput('   \n  '),
      /without producing plan text/i,
    );
  });
});

describe('isCardAwaitingPlanApproval', () => {
  it('returns true for cards in plan_review or with awaiting_approval plan', () => {
    assert.equal(isCardAwaitingPlanApproval({ column: 'plan_review' }), true);
    assert.equal(
      isCardAwaitingPlanApproval({
        column: 'todo',
        plan: {
          content: 'Plan',
          status: 'awaiting_approval',
          generatedAt: '2026-01-01T00:00:00.000Z',
        },
      }),
      true,
    );
  });

  it('returns false for approved plans or terminal columns', () => {
    assert.equal(
      isCardAwaitingPlanApproval({
        column: 'in_progress',
        plan: {
          content: 'Plan',
          status: 'approved',
          generatedAt: '2026-01-01T00:00:00.000Z',
          approvedAt: '2026-01-01T00:05:00.000Z',
        },
      }),
      false,
    );
    assert.equal(
      isCardAwaitingPlanApproval({
        column: 'cancelled',
        plan: {
          content: 'Plan',
          status: 'awaiting_approval',
          generatedAt: '2026-01-01T00:00:00.000Z',
        },
      }),
      false,
    );
  });
});

describe('canDraftPlanForCard', () => {
  it('allows drafting a plan on idle triage, todo, and plan_review cards', () => {
    assert.equal(
      canDraftPlanForCard({ column: 'triage', agentStatus: 'idle' }),
      true,
    );
    assert.equal(
      canDraftPlanForCard({ column: 'todo', agentStatus: 'idle' }),
      true,
    );
    assert.equal(
      canDraftPlanForCard({ column: 'plan_review', agentStatus: 'idle' }),
      true,
    );
  });

  it('disallows drafting a plan on running, queued, or terminal cards', () => {
    assert.equal(
      canDraftPlanForCard({ column: 'todo', agentStatus: 'running' }),
      false,
    );
    assert.equal(
      canDraftPlanForCard({ column: 'todo', agentStatus: 'queued' }),
      false,
    );
    assert.equal(
      canDraftPlanForCard({ column: 'done', agentStatus: 'idle' }),
      false,
    );
    assert.equal(
      canDraftPlanForCard({ column: 'cancelled', agentStatus: 'idle' }),
      false,
    );
    assert.equal(
      canDraftPlanForCard({ column: 'pr_review', agentStatus: 'idle' }),
      false,
    );
  });
});
