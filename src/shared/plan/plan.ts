import { isTerminalColumn, type Card } from '../types.js';

const MAX_PLAN_LENGTH = 16_000;
// eslint-disable-next-line no-control-regex
const ANSI_ESCAPE_RE = /\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g;
const JSON_ESCAPE_TOKEN_RE = /\\(u[0-9a-fA-F]{4}|["\\/bfnrt])/g;

const decodeJsonEscapedFallback = (input: string): string => {
  return input.replace(JSON_ESCAPE_TOKEN_RE, (_match, seq: string) => {
    switch (seq) {
      case 'n':
        return '\n';
      case 'r':
        return '\r';
      case 't':
        return '\t';
      case 'b':
        return '\b';
      case 'f':
        return '\f';
      case '"':
        return '"';
      case '\\':
        return '\\';
      case '/':
        return '/';
      default:
        if (seq.startsWith('u')) {
          return String.fromCharCode(Number.parseInt(seq.slice(1), 16));
        }
        return seq;
    }
  });
};

/**
 * Normalizes plan Markdown content.
 * Strips ANSI escapes, normalizes CRLF to LF, and decodes JSON-escaped
 * single-line strings (e.g. `\n`, `\"`, `\u0026`, `\u003e` from raw stream-json
 * CLI output or previously saved cards).
 */
export const normalizePlanContent = (rawContent: string): string => {
  const cleaned = rawContent.replace(ANSI_ESCAPE_RE, '').replace(/\r\n/g, '\n');
  const trimmed = cleaned.trim();
  if (!trimmed) return '';

  // Detect a JSON-encoded string literal: no real newlines, contains literal \n
  if (!trimmed.includes('\n') && /\\n/.test(trimmed)) {
    try {
      const parsed = JSON.parse(`"${trimmed}"`);
      if (typeof parsed === 'string') {
        return parsed.replace(/\r\n/g, '\n').trim();
      }
    } catch {
      return decodeJsonEscapedFallback(trimmed).replace(/\r\n/g, '\n').trim();
    }
  }

  return trimmed;
};

/**
 * Extracts a clean implementation plan from raw or parsed agent output.
 * Prefers content delimited by `PLAN_START` ... `PLAN_END` markers;
 * falls back to the cleaned output when markers are omitted.
 */
export const extractPlanFromOutput = (rawOutput: string): string => {
  const cleaned = rawOutput.replace(ANSI_ESCAPE_RE, '').replace(/\r\n/g, '\n');
  const markerRe = /PLAN_START(?:\\n|\s*\n?)([\s\S]*?)(?:\\n|\n?\s*)PLAN_END/gi;
  let lastMatch: RegExpExecArray | null = null;
  let match: RegExpExecArray | null;
  while ((match = markerRe.exec(cleaned)) !== null) {
    lastMatch = match;
  }

  const candidate = normalizePlanContent(lastMatch ? lastMatch[1] : cleaned);

  if (!candidate) {
    return 'Agent completed planning without producing plan text. Check the agent output in Comments.';
  }

  if (candidate.length <= MAX_PLAN_LENGTH) {
    return candidate;
  }
  return `${candidate.slice(0, MAX_PLAN_LENGTH - 32).trimEnd()}\n\n... (plan truncated)`;
};

export const isCardAwaitingPlanApproval = (
  card: Pick<Card, 'column' | 'plan'>,
): boolean => {
  if (isTerminalColumn(card.column)) return false;
  return (
    card.column === 'plan_review' || card.plan?.status === 'awaiting_approval'
  );
};

export const canDraftPlanForCard = (
  card: Pick<Card, 'column' | 'agentStatus'>,
): boolean => {
  if (isTerminalColumn(card.column)) return false;
  if (card.agentStatus === 'running' || card.agentStatus === 'queued')
    return false;
  return (
    card.column === 'triage' ||
    card.column === 'todo' ||
    card.column === 'plan_review'
  );
};
