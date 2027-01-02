import {
  isTerminalColumn,
  type AgentStatus,
  type Card,
  type CreditErrorInfo,
  type RunMode,
} from '../types.js';

export interface DetectedCreditError {
  message: string;
  resetHint?: string;
}

export interface CardAction {
  mode: RunMode;
  label:
    | 'Run Agent Now'
    | 'Running...'
    | 'Retry'
    | 'Continue'
    | 'Approve & Implement';
  endpoint: 'run' | 'continue' | 'approve-plan';
  variant: 'primary' | 'continue' | 'approve';
  disabled: boolean;
}

export const STATUS_LABELS: Record<AgentStatus, string> = {
  idle: 'idle',
  queued: 'queued',
  running: 'running',
  error: 'error',
  out_of_credit: 'out of credit',
};

// eslint-disable-next-line no-control-regex
const ANSI_ESCAPE_RE = /\x1B\[[0-?]*[ -/]*[@-~]/g;
const RESET_HINT_REGEX = /Resets in [^.\n"]+/i;

const OUT_OF_CREDIT_PATTERNS: RegExp[] = [
  /\bRESOURCE_EXHAUSTED\b/i,
  /individual quota reached/i,
  /quota (?:reached|exceeded|exhausted)/i,
  /exceeded your current quota/i,
  /insufficient[_ ](?:quota|credits?|balance)/i,
  /out of credits?/i,
  /credit balance (?:is )?too low/i,
  /usage limit reached/i,
];

const stripAnsiCodes = (text: string): string => {
  return text.replace(ANSI_ESCAPE_RE, '');
};

const extractResetHint = (text: string): string | undefined => {
  const match = text.match(RESET_HINT_REGEX);
  return match ? `${match[0].trim()}.` : undefined;
};

const parseAgyError = (output: string): DetectedCreditError | null => {
  const lines = output.split(/\r?\n/);
  return lines.reduce<DetectedCreditError | null>((found, line) => {
    if (found) return found;
    const match = line.trim().match(/^AGY_ERROR:\s*(\{.+\})\s*$/);
    if (!match) return null;
    try {
      const parsed = JSON.parse(match[1]) as {
        status?: unknown;
        error_code?: unknown;
        short_error?: unknown;
      };
      if (parsed.status === 'RESOURCE_EXHAUSTED' || parsed.error_code === 429) {
        const message =
          typeof parsed.short_error === 'string' && parsed.short_error.trim()
            ? parsed.short_error.trim()
            : 'Quota exhausted (RESOURCE_EXHAUSTED).';
        return {
          message,
          resetHint: extractResetHint(message) ?? extractResetHint(output),
        };
      }
    } catch {
      // Ignore malformed JSON lines and fall through to pattern checks.
    }
    return null;
  }, null);
};

const parseJsonStreamCreditError = (
  output: string,
): DetectedCreditError | null => {
  const lines = output.split(/\r?\n/);
  return lines.reduce<DetectedCreditError | null>((found, line) => {
    if (found) return found;
    const trimmed = line.trim();
    if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return null;
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      const type = typeof parsed.type === 'string' ? parsed.type : '';
      const isErrorEvent =
        type === 'error' ||
        (type === 'result' &&
          Boolean(parsed.is_error || parsed.status === 'error'));
      if (!isErrorEvent) return null;

      const nested = parsed.error as
        Record<string, unknown> | string | undefined;
      const candidate =
        (typeof parsed.short_error === 'string' && parsed.short_error) ||
        (typeof parsed.message === 'string' && parsed.message) ||
        (typeof parsed.result === 'string' && parsed.result) ||
        (typeof nested === 'string' && nested) ||
        (nested &&
        typeof nested === 'object' &&
        typeof nested.message === 'string'
          ? nested.message
          : '');
      const status =
        typeof parsed.status === 'string'
          ? parsed.status
          : nested &&
              typeof nested === 'object' &&
              typeof nested.status === 'string'
            ? nested.status
            : '';
      const code =
        typeof parsed.error_code === 'number'
          ? parsed.error_code
          : nested &&
              typeof nested === 'object' &&
              typeof nested.code === 'number'
            ? nested.code
            : undefined;

      if (
        status === 'RESOURCE_EXHAUSTED' ||
        code === 429 ||
        OUT_OF_CREDIT_PATTERNS.some((p) => p.test(candidate))
      ) {
        const message =
          candidate.trim() || 'Quota exhausted (RESOURCE_EXHAUSTED).';
        return {
          message,
          resetHint: extractResetHint(message) ?? extractResetHint(output),
        };
      }
    } catch {
      // Ignore malformed JSON lines.
    }
    return null;
  }, null);
};

export const detectOutOfCredit = (
  output: string,
): DetectedCreditError | null => {
  const cleaned = stripAnsiCodes(output);
  if (!cleaned.trim()) return null;

  const agyError = parseAgyError(cleaned);
  if (agyError) return agyError;

  const streamError = parseJsonStreamCreditError(cleaned);
  if (streamError) return streamError;

  const matchedPattern = OUT_OF_CREDIT_PATTERNS.find((pattern) =>
    pattern.test(cleaned),
  );
  if (matchedPattern) {
    const matchedLine = cleaned
      .split(/\r?\n/)
      .find((line) => matchedPattern.test(line))
      ?.trim();
    return {
      message:
        matchedLine || 'Agent ran out of credit or reached its quota limit.',
      resetHint: extractResetHint(cleaned),
    };
  }

  return null;
};

const findLatestAgentRunOutput = (
  card: Pick<Card, 'comments'>,
): string | null => {
  const relevantComment = [...card.comments].reverse().find((comment) => {
    if (comment.author === 'user') return false;
    const text = comment.text.trim();
    if (text.startsWith('⚠️ Agent exited with')) return false;
    if (text.startsWith('❌') || text.startsWith('🛑') || text.startsWith('✅'))
      return true;
    return comment.author !== 'system';
  });
  if (!relevantComment) return null;

  const text = relevantComment.text.trim();
  if (text.startsWith('❌') || text.startsWith('🛑') || text.startsWith('✅')) {
    return null;
  }

  const firstNewline = relevantComment.text.indexOf('\n');
  if (firstNewline === -1) return null;
  return relevantComment.text.slice(firstNewline + 1);
};

export const getCardCreditError = (
  card: Pick<Card, 'agentStatus' | 'creditError' | 'comments' | 'updatedAt'>,
): CreditErrorInfo | null => {
  if (card.agentStatus === 'out_of_credit') {
    if (card.creditError) return card.creditError;
    return {
      message: 'Agent ran out of credit or reached its quota limit.',
      detectedAt: card.updatedAt,
    };
  }

  // Backwards compatibility for cards saved with agentStatus === 'error' before out_of_credit existed.
  if (card.agentStatus === 'error') {
    const latestOutput = findLatestAgentRunOutput(card);
    if (!latestOutput) return null;
    const detected = detectOutOfCredit(latestOutput);
    if (!detected) return null;
    return {
      ...detected,
      detectedAt: card.updatedAt,
    };
  }

  return null;
};

export const isCardOutOfCredit = (
  card: Pick<Card, 'agentStatus' | 'creditError' | 'comments' | 'updatedAt'>,
): boolean => {
  return getCardCreditError(card) !== null;
};

export const getCardAction = (
  card: Pick<
    Card,
    'column' | 'agentStatus' | 'creditError' | 'comments' | 'updatedAt' | 'plan'
  >,
): CardAction => {
  if (card.column === 'cancelled') {
    return {
      mode: 'run',
      label: 'Run Agent Now',
      endpoint: 'run',
      variant: 'primary',
      disabled: true,
    };
  }

  if (card.agentStatus === 'running') {
    return {
      mode: 'run',
      label: 'Running...',
      endpoint: 'run',
      variant: 'primary',
      disabled: true,
    };
  }

  if (isCardOutOfCredit(card)) {
    return {
      mode: 'continue',
      label: 'Continue',
      endpoint: 'continue',
      variant: 'continue',
      disabled: false,
    };
  }

  if (card.agentStatus === 'error') {
    return {
      mode: 'run',
      label: 'Retry',
      endpoint: 'run',
      variant: 'primary',
      disabled: false,
    };
  }

  if (
    !isTerminalColumn(card.column) &&
    card.plan?.status === 'awaiting_approval'
  ) {
    return {
      mode: 'run',
      label: 'Approve & Implement',
      endpoint: 'approve-plan',
      variant: 'approve',
      disabled: false,
    };
  }

  return {
    mode: 'run',
    label: 'Run Agent Now',
    endpoint: 'run',
    variant: 'primary',
    disabled: false,
  };
};
