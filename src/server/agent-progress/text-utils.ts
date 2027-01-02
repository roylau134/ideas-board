import type { AgentProgressPhase } from '../../shared/types.js';

// eslint-disable-next-line no-control-regex
const ANSI_CSI_RE = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;
// eslint-disable-next-line no-control-regex
const ANSI_OSC_RE = /\x1b\][^\x07]*(?:\x07|\x1b\\)/g;

const PREFERRED_PARAM_KEYS = [
  'toolSummary',
  'CommandLine',
  'command',
  'cmd',
  'Path',
  'file_path',
  'path',
  'TargetFile',
  'query',
  'Query',
  'url',
  'Url',
  'pattern',
  'Description',
  'Role',
  'Title',
];

export interface ParsedProgressEvent {
  phase?: AgentProgressPhase;
  activity?: string;
  step?: string;
  logText?: string;
  resultText?: string;
  isDelta?: boolean;
  isStructured: boolean;
}

export const stripAnsi = (text: string): string => {
  return text.replace(ANSI_OSC_RE, '').replace(ANSI_CSI_RE, '');
};

export const truncateSingleLine = (text: string, maxLen: number): string => {
  const collapsed = text.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= maxLen) return collapsed;
  return `${collapsed.slice(0, Math.max(0, maxLen - 1))}…`;
};

export const formatClock = (date: Date): string => {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
};

export const summarizeToolTarget = (params: unknown): string => {
  if (typeof params === 'string') {
    return truncateSingleLine(params, 80);
  }
  if (!params || typeof params !== 'object') {
    return '';
  }

  const record = params as Record<string, unknown>;
  const preferredKey = PREFERRED_PARAM_KEYS.find((key) => {
    const val = record[key];
    return typeof val === 'string' && val.trim().length > 0;
  });
  if (preferredKey) {
    return truncateSingleLine(record[preferredKey] as string, 80);
  }

  const fallbackVal = Object.values(record).find(
    (val): val is string => typeof val === 'string' && val.trim().length > 0,
  );
  if (fallbackVal) {
    return truncateSingleLine(fallbackVal, 80);
  }

  return '';
};
