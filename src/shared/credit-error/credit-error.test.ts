import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { Card } from '../types.js';

import {
  detectOutOfCredit,
  getCardAction,
  getCardCreditError,
  isCardOutOfCredit,
  STATUS_LABELS,
} from './credit-error.js';

const makeCard = (overrides: Partial<Card> = {}): Card => {
  return {
    id: 'card_credit_1',
    title: 'Implement feature',
    description: '',
    column: 'in_progress',
    agentStatus: 'idle',
    comments: [],
    createdAt: '2026-12-28T02:00:00.000Z',
    updatedAt: '2026-12-28T02:00:00.000Z',
    ...overrides,
  };
};

describe('detectOutOfCredit', () => {
  it('parses AGY_ERROR JSON with RESOURCE_EXHAUSTED and reset hint', () => {
    const output = [
      'error: Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 3h34m52s.',
      'AGY_ERROR: {"short_error":"RESOURCE_EXHAUSTED (code 429): Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 3h34m52s.","status":"RESOURCE_EXHAUSTED","error_code":429,"code_kind":"http","retryable":true,"error_id":"err-1"}',
    ].join('\n');

    const detected = detectOutOfCredit(output);
    assert.ok(detected);
    assert.match(detected.message, /RESOURCE_EXHAUSTED/);
    assert.equal(detected.resetHint, 'Resets in 3h34m52s.');
  });

  it('parses third-party usage limit AGY_ERROR output', () => {
    const output = [
      'error: 5-hour third-party usage limit reached. Switch to Gemini models or wait for your limit to reset. Resets in 4h57m30s.',
      'AGY_ERROR: {"short_error":"RESOURCE_EXHAUSTED (code 429): 5-hour third-party usage limit reached. Switch to Gemini models or wait for your limit to reset. Resets in 4h57m30s.","status":"RESOURCE_EXHAUSTED","error_code":429,"code_kind":"http","retryable":true}',
    ].join('\n');

    const detected = detectOutOfCredit(output);
    assert.ok(detected);
    assert.match(detected.message, /third-party usage limit reached/i);
    assert.equal(detected.resetHint, 'Resets in 4h57m30s.');
  });

  it('detects stream-json error and result events with quota exhaustion', () => {
    const streamError = JSON.stringify({
      type: 'error',
      status: 'RESOURCE_EXHAUSTED',
      error_code: 429,
      message: 'Quota exceeded. Resets in 45m.',
    });
    const detectedErr = detectOutOfCredit(streamError);
    assert.ok(detectedErr);
    assert.equal(detectedErr.message, 'Quota exceeded. Resets in 45m.');
    assert.equal(detectedErr.resetHint, 'Resets in 45m.');

    const streamResult = JSON.stringify({
      type: 'result',
      is_error: true,
      result:
        'You have exceeded your current quota, please check your plan and billing details.',
    });
    const detectedRes = detectOutOfCredit(streamResult);
    assert.ok(detectedRes);
    assert.match(detectedRes.message, /exceeded your current quota/i);
  });

  it('detects plain-text and ANSI-colored credit exhaustion messages', () => {
    const samples = [
      '\x1b[31mError: Individual quota reached. Resets in 1h20m.\x1b[0m',
      'API error: You exceeded your current quota for this billing period',
      'fatal: insufficient_quota while calling model',
      'Request failed: credit balance is too low to continue',
      'Error: out of credit on workspace account',
      'Error: 5-hour usage limit reached. Resets in 2h.',
    ];

    samples.forEach((sample) => {
      const detected = detectOutOfCredit(sample);
      assert.ok(detected, `Expected credit error for: ${sample}`);
      assert.ok(detected.message.length > 0);
    });
  });

  it('returns null for empty output and non-credit failures', () => {
    assert.equal(detectOutOfCredit(''), null);
    assert.equal(detectOutOfCredit('   \n  '), null);
    assert.equal(
      detectOutOfCredit('TypeError: Cannot read properties of undefined'),
      null,
    );
    assert.equal(detectOutOfCredit('npm test failed: 2 tests failed'), null);
    assert.equal(
      detectOutOfCredit(
        'AGY_ERROR: {"short_error":"INTERNAL (code 500)","status":"INTERNAL","error_code":500}',
      ),
      null,
    );
  });
});

describe('getCardCreditError, isCardOutOfCredit, getCardAction, and STATUS_LABELS', () => {
  it('returns explicit creditError and fallback for out_of_credit cards', () => {
    const withDetails = makeCard({
      agentStatus: 'out_of_credit',
      creditError: {
        message: 'RESOURCE_EXHAUSTED (code 429): Individual quota reached.',
        resetHint: 'Resets in 2h.',
        detectedAt: '2026-12-28T03:00:00.000Z',
      },
    });
    assert.equal(isCardOutOfCredit(withDetails), true);
    assert.deepEqual(getCardCreditError(withDetails), withDetails.creditError);

    const withoutDetails = makeCard({
      agentStatus: 'out_of_credit',
      updatedAt: '2026-12-28T04:00:00.000Z',
    });
    assert.equal(isCardOutOfCredit(withoutDetails), true);
    assert.equal(
      getCardCreditError(withoutDetails)?.detectedAt,
      '2026-12-28T04:00:00.000Z',
    );
  });

  it('detects legacy error cards whose latest agent run hit quota limits and ignores superseded errors', () => {
    const legacyQuotaCard = makeCard({
      agentStatus: 'error',
      comments: [
        {
          id: 'c1',
          author: 'agent',
          text: '🤖 Starting task in `/repo`...\nerror: Individual quota reached. Resets in 3h10m.\nAGY_ERROR: {"short_error":"RESOURCE_EXHAUSTED (code 429): Individual quota reached. Resets in 3h10m.","status":"RESOURCE_EXHAUSTED","error_code":429}',
          createdAt: '2026-12-28T02:10:00.000Z',
        },
        {
          id: 'c2',
          author: 'agent',
          text: '⚠️ Agent exited with code 3 after 1m 10s. Review the output above and retry.',
          createdAt: '2026-12-28T02:11:10.000Z',
        },
      ],
    });
    assert.equal(isCardOutOfCredit(legacyQuotaCard), true);
    assert.equal(
      getCardCreditError(legacyQuotaCard)?.resetHint,
      'Resets in 3h10m.',
    );

    const supersededByGenericError = makeCard({
      agentStatus: 'error',
      comments: [
        ...legacyQuotaCard.comments,
        {
          id: 'c3',
          author: 'agent',
          text: '🤖 Starting task in `/repo`...\nSyntaxError: Unexpected token',
          createdAt: '2026-12-28T03:00:00.000Z',
        },
        {
          id: 'c4',
          author: 'agent',
          text: '⚠️ Agent exited with code 1 after 5s. Review the output above and retry.',
          createdAt: '2026-12-28T03:00:05.000Z',
        },
      ],
    });
    assert.equal(isCardOutOfCredit(supersededByGenericError), false);
    assert.equal(getCardCreditError(supersededByGenericError), null);

    const supersededByLaunchError = makeCard({
      agentStatus: 'error',
      comments: [
        ...legacyQuotaCard.comments,
        {
          id: 'c5',
          author: 'agent',
          text: '❌ Cannot run agent: invalid repo path',
          createdAt: '2026-12-28T03:05:00.000Z',
        },
      ],
    });
    assert.equal(isCardOutOfCredit(supersededByLaunchError), false);
  });

  it('computes Continue for out_of_credit, Retry for regular errors, Running for active runs, and disables cancelled cards', () => {
    assert.deepEqual(
      getCardAction(makeCard({ agentStatus: 'out_of_credit' })),
      {
        mode: 'continue',
        label: 'Continue',
        endpoint: 'continue',
        variant: 'continue',
        disabled: false,
      },
    );

    assert.deepEqual(getCardAction(makeCard({ agentStatus: 'error' })), {
      mode: 'run',
      label: 'Retry',
      endpoint: 'run',
      variant: 'primary',
      disabled: false,
    });

    assert.deepEqual(getCardAction(makeCard({ agentStatus: 'running' })), {
      mode: 'run',
      label: 'Running...',
      endpoint: 'run',
      variant: 'primary',
      disabled: true,
    });

    assert.deepEqual(getCardAction(makeCard({ agentStatus: 'idle' })), {
      mode: 'run',
      label: 'Run Agent Now',
      endpoint: 'run',
      variant: 'primary',
      disabled: false,
    });

    assert.deepEqual(
      getCardAction(
        makeCard({ column: 'cancelled', agentStatus: 'out_of_credit' }),
      ),
      {
        mode: 'run',
        label: 'Run Agent Now',
        endpoint: 'run',
        variant: 'primary',
        disabled: true,
      },
    );

    assert.equal(STATUS_LABELS.out_of_credit, 'out of credit');
  });

  it('returns Approve & Implement for non-terminal cards with a plan awaiting approval and preserves precedence', () => {
    const awaitingPlan = {
      content: '## Plan\n1. Do work',
      status: 'awaiting_approval' as const,
      generatedAt: '2026-12-28T02:30:00.000Z',
    };

    assert.deepEqual(
      getCardAction(
        makeCard({
          column: 'plan_review',
          agentStatus: 'idle',
          plan: awaitingPlan,
        }),
      ),
      {
        mode: 'run',
        label: 'Approve & Implement',
        endpoint: 'approve-plan',
        variant: 'approve',
        disabled: false,
      },
    );

    // Approved plan reverts to Run Agent Now
    assert.deepEqual(
      getCardAction(
        makeCard({
          column: 'in_progress',
          agentStatus: 'idle',
          plan: { ...awaitingPlan, status: 'approved' },
        }),
      ),
      {
        mode: 'run',
        label: 'Run Agent Now',
        endpoint: 'run',
        variant: 'primary',
        disabled: false,
      },
    );

    // Card in plan_review without a plan keeps Run Agent Now
    assert.deepEqual(
      getCardAction(
        makeCard({
          column: 'plan_review',
          agentStatus: 'idle',
          plan: undefined,
        }),
      ),
      {
        mode: 'run',
        label: 'Run Agent Now',
        endpoint: 'run',
        variant: 'primary',
        disabled: false,
      },
    );

    // Terminal columns never offer Approve & Implement
    assert.deepEqual(
      getCardAction(
        makeCard({
          column: 'done',
          agentStatus: 'idle',
          plan: awaitingPlan,
        }),
      ),
      {
        mode: 'run',
        label: 'Run Agent Now',
        endpoint: 'run',
        variant: 'primary',
        disabled: false,
      },
    );

    assert.deepEqual(
      getCardAction(
        makeCard({
          column: 'cancelled',
          agentStatus: 'idle',
          plan: awaitingPlan,
        }),
      ),
      {
        mode: 'run',
        label: 'Run Agent Now',
        endpoint: 'run',
        variant: 'primary',
        disabled: true,
      },
    );

    // Recovery & active states take precedence over awaiting_approval
    assert.deepEqual(
      getCardAction(
        makeCard({
          column: 'plan_review',
          agentStatus: 'running',
          plan: awaitingPlan,
        }),
      ),
      {
        mode: 'run',
        label: 'Running...',
        endpoint: 'run',
        variant: 'primary',
        disabled: true,
      },
    );

    assert.deepEqual(
      getCardAction(
        makeCard({
          column: 'plan_review',
          agentStatus: 'out_of_credit',
          plan: awaitingPlan,
        }),
      ),
      {
        mode: 'continue',
        label: 'Continue',
        endpoint: 'continue',
        variant: 'continue',
        disabled: false,
      },
    );

    assert.deepEqual(
      getCardAction(
        makeCard({
          column: 'plan_review',
          agentStatus: 'error',
          plan: awaitingPlan,
        }),
      ),
      {
        mode: 'run',
        label: 'Retry',
        endpoint: 'run',
        variant: 'primary',
        disabled: false,
      },
    );
  });
});
