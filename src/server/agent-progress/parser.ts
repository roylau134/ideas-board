import { parseJsonEvent } from './json-events.js';
import {
  formatClock,
  stripAnsi,
  summarizeToolTarget,
  truncateSingleLine,
  type ParsedProgressEvent,
} from './text-utils.js';

export {
  formatClock,
  stripAnsi,
  summarizeToolTarget,
  truncateSingleLine,
  type ParsedProgressEvent,
};

export const parseProgressLine = (
  rawLine: string,
  source: 'stdout' | 'stderr',
  now: Date = new Date(),
): ParsedProgressEvent | null => {
  const cleaned = stripAnsi(rawLine).replace(/\r$/, '');
  const trimmed = cleaned.trim();
  if (!trimmed) return null;

  const ts = formatClock(now);

  if (source === 'stdout' && trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parseJsonEvent(parsed as Record<string, unknown>, ts);
      }
    } catch {
      // Fall through to plain-text handling.
    }
  }

  const snippet = truncateSingleLine(trimmed, 100);
  const icon = source === 'stderr' ? '⚠️ ' : '';
  return {
    phase: source === 'stderr' ? undefined : 'running',
    activity: snippet,
    step: `[${ts}] ${icon}${truncateSingleLine(trimmed, 80)}`,
    logText: `${cleaned}\n`,
    isStructured: false,
  };
};
