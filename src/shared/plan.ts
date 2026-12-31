import { isTerminalColumn, type Card } from './types.js';

const MAX_PLAN_LENGTH = 16_000;
const ANSI_ESCAPE_RE = /\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g;

/**
 * Extracts a clean implementation plan from raw agent output.
 * Prefers content delimited by `PLAN_START` ... `PLAN_END` markers;
 * falls back to the cleaned output when markers are omitted.
 */
export function extractPlanFromOutput(rawOutput: string): string {
  const cleaned = rawOutput.replace(ANSI_ESCAPE_RE, '').replace(/\r\n/g, '\n');
  const startMatch = /PLAN_START\s*\n?([\s\S]*?)\n?\s*PLAN_END/i.exec(cleaned);
  const candidate = (startMatch ? startMatch[1] : cleaned).trim();

  if (!candidate) {
    return 'Agent completed planning without producing plan text. Check the agent output in Comments.';
  }

  if (candidate.length <= MAX_PLAN_LENGTH) {
    return candidate;
  }
  return `${candidate.slice(0, MAX_PLAN_LENGTH - 32).trimEnd()}\n\n... (plan truncated)`;
}

export function isCardAwaitingPlanApproval(
  card: Pick<Card, 'column' | 'plan'>,
): boolean {
  if (isTerminalColumn(card.column)) return false;
  return card.column === 'plan_review' || card.plan?.status === 'awaiting_approval';
}

export function canDraftPlanForCard(
  card: Pick<Card, 'column' | 'agentStatus'>,
): boolean {
  if (isTerminalColumn(card.column)) return false;
  if (card.agentStatus === 'running' || card.agentStatus === 'queued') return false;
  return card.column === 'triage' || card.column === 'todo' || card.column === 'plan_review';
}
