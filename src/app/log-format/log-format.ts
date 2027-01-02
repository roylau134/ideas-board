export type ReadableLogKind =
  | 'start'
  | 'tool'
  | 'tool_done'
  | 'thinking'
  | 'progress'
  | 'result'
  | 'error'
  | 'warning'
  | 'text';

export type LogSource = 'server' | 'llm';

export interface ReadableLogEntry {
  timestamp?: string;
  icon: string;
  text: string;
  raw: string;
  kind: ReadableLogKind;
  source: LogSource;
  count?: number;
}

const TIMESTAMP_PREFIX_RE = /^\[(\d{2}:\d{2}:\d{2})\]\s*(.*)$/;
const SERVER_PREFIX_RE = /^\[Server\]\s*(.*)$/i;

const isLegacyServerLogBody = (body: string): boolean => {
  if (
    body.startsWith('🤖 ') ||
    body.startsWith('▶️ ') ||
    body.startsWith('⏳ ') ||
    body.startsWith('🔄 Reattached')
  ) {
    return true;
  }
  if (body.startsWith('⚠️ ') && /Still running — no output for/i.test(body)) {
    return true;
  }
  if (
    body.startsWith('🚀 ') &&
    /^🚀\s+(?:Starting|Continuing|Resolving|Updating|Planning)\b/i.test(body)
  ) {
    return true;
  }
  if (
    /^✅\s+(?:Finished cleanly|Plan ready)\s+in\b/i.test(body) ||
    body.startsWith('🛑 ') ||
    body.startsWith('⏸️ Paused — out of credit') ||
    /^❌\s+(?:Exited with|Failed to launch|Blocked by headless tool permission denial)/i.test(
      body,
    )
  ) {
    return true;
  }
  return false;
};

const TOOL_ACTION_LABELS: Record<
  string,
  { present: string; past: string; icon: string }
> = {
  read_file: { present: 'Reading file', past: 'Read file', icon: '📖' },
  view_file: { present: 'Viewing file', past: 'Viewed file', icon: '📖' },
  edit_file: { present: 'Editing file', past: 'Edited file', icon: '✏️' },
  replace_file_content: {
    present: 'Editing file',
    past: 'Edited file',
    icon: '✏️',
  },
  multi_replace_file_content: {
    present: 'Editing file',
    past: 'Edited file',
    icon: '✏️',
  },
  write_file: { present: 'Writing file', past: 'Wrote file', icon: '📝' },
  write_to_file: { present: 'Writing file', past: 'Wrote file', icon: '📝' },
  run_command: { present: 'Running command', past: 'Ran command', icon: '⚙️' },
  bash: { present: 'Running command', past: 'Ran command', icon: '⚙️' },
  grep_search: { present: 'Searching code', past: 'Searched code', icon: '🔍' },
  find_by_name: { present: 'Finding files', past: 'Found files', icon: '🔍' },
  list_dir: { present: 'Listing folder', past: 'Listed folder', icon: '📁' },
  search_web: {
    present: 'Searching the web',
    past: 'Searched the web',
    icon: '🌐',
  },
  update_steps: { present: 'Updating plan', past: 'Updated plan', icon: '📋' },
};

const humanizeToken = (raw: string): string => {
  const spaced = raw
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!spaced) return '';
  return spaced.charAt(0).toUpperCase() + spaced.slice(1).toLowerCase();
};

const shortenPathTarget = (target: string): string => {
  const trimmed = target.trim();
  if (
    !trimmed.includes('/') ||
    trimmed.includes('://') ||
    trimmed.includes(' ')
  ) {
    return trimmed;
  }
  const parts = trimmed.split('/').filter(Boolean);
  if (parts.length <= 2) return trimmed;
  return parts.slice(-2).join('/');
};

const formatToolUseBody = (body: string): { icon: string; text: string } => {
  const colonIdx = body.indexOf(':');
  const rawName = (colonIdx >= 0 ? body.slice(0, colonIdx) : body).trim();
  const rawTarget = colonIdx >= 0 ? body.slice(colonIdx + 1).trim() : '';
  const mapped = TOOL_ACTION_LABELS[rawName.toLowerCase()];

  if (mapped) {
    const target = rawTarget ? shortenPathTarget(rawTarget) : '';
    return {
      icon: mapped.icon,
      text: target ? `${mapped.present}: ${target}` : mapped.present,
    };
  }

  const friendlyName = humanizeToken(rawName) || 'Running tool';
  const target = rawTarget ? shortenPathTarget(rawTarget) : '';
  return {
    icon: '🔧',
    text: target ? `${friendlyName}: ${target}` : friendlyName,
  };
};

const formatToolResultBody = (
  body: string,
  isError: boolean,
): { icon: string; text: string } => {
  const match = body.match(/^([^\s(]+)\s*\(([^)]+)\)$/);
  if (match) {
    const rawName = match[1];
    const rawStatus = match[2].trim().toLowerCase();
    const mapped = TOOL_ACTION_LABELS[rawName.toLowerCase()];
    if (isError || rawStatus === 'failed' || rawStatus === 'error') {
      const label = mapped ? mapped.present : humanizeToken(rawName);
      return { icon: '⚠️', text: `${label} failed` };
    }
    const label = mapped
      ? mapped.past
      : `Finished ${humanizeToken(rawName).toLowerCase()}`;
    return { icon: '✓', text: label };
  }

  if (
    body === 'Tool finished' ||
    body === 'Tool done' ||
    body === 'Tool success'
  ) {
    return { icon: '✓', text: 'Finished step' };
  }

  return { icon: isError ? '⚠️' : '✓', text: body };
};

const formatBulletBody = (body: string): { icon: string; text: string } => {
  const normalized = body.trim();
  if (/^step_update$/i.test(normalized)) {
    return { icon: '📋', text: 'Updated progress' };
  }

  const colonIdx = normalized.indexOf(':');
  if (colonIdx > 0) {
    const head = normalized.slice(0, colonIdx).trim();
    const tail = normalized.slice(colonIdx + 1).trim();
    if (/^[a-z0-9_-]+$/i.test(head) && /[_-]/.test(head)) {
      return {
        icon: '📋',
        text: tail ? `${humanizeToken(head)}: ${tail}` : humanizeToken(head),
      };
    }
  }

  if (/^[a-z0-9_-]+$/i.test(normalized) && /[_-]/.test(normalized)) {
    return { icon: '📋', text: humanizeToken(normalized) };
  }

  return { icon: '•', text: normalized };
};

export const formatReadableLogLine = (
  rawLine: string,
): ReadableLogEntry | null => {
  const trimmed = rawLine.trim();
  if (!trimmed) return null;

  let timestamp: string | undefined;
  let body = trimmed;
  let explicitServer = false;

  const leadingServerMatch = body.match(SERVER_PREFIX_RE);
  if (leadingServerMatch) {
    explicitServer = true;
    body = leadingServerMatch[1].trim();
  }

  const tsMatch = body.match(TIMESTAMP_PREFIX_RE);
  if (tsMatch) {
    timestamp = tsMatch[1];
    body = tsMatch[2].trim();
  }

  const postTsServerMatch = body.match(SERVER_PREFIX_RE);
  if (postTsServerMatch) {
    explicitServer = true;
    body = postTsServerMatch[1].trim();
  }

  const source: LogSource =
    explicitServer || isLegacyServerLogBody(body) ? 'server' : 'llm';

  if (body.startsWith('🚀 ')) {
    return {
      timestamp,
      icon: '🚀',
      text: body.slice(3).trim(),
      raw: rawLine,
      kind: 'start',
      source,
    };
  }
  if (body.startsWith('🤖 ') || body.startsWith('▶️ ')) {
    const spaceIdx = body.indexOf(' ');
    const icon = spaceIdx > 0 ? body.slice(0, spaceIdx) : '🤖';
    const text = (
      spaceIdx > 0 ? body.slice(spaceIdx + 1).trim() : body
    ).replace(/`/g, '');
    return { timestamp, icon, text, raw: rawLine, kind: 'start', source };
  }
  if (body.startsWith('🔧 ')) {
    const formatted = formatToolUseBody(body.slice(3).trim());
    return { timestamp, ...formatted, raw: rawLine, kind: 'tool', source };
  }
  if (body.startsWith('📎 ')) {
    const formatted = formatToolResultBody(body.slice(3).trim(), false);
    return { timestamp, ...formatted, raw: rawLine, kind: 'tool_done', source };
  }
  if (body.startsWith('💭 ')) {
    return {
      timestamp,
      icon: '💭',
      text: body.slice(3).trim(),
      raw: rawLine,
      kind: 'thinking',
      source,
    };
  }
  if (body.startsWith('📋 ')) {
    return {
      timestamp,
      icon: '📋',
      text: body.slice(3).trim(),
      raw: rawLine,
      kind: 'progress',
      source,
    };
  }
  if (body.startsWith('• ')) {
    const formatted = formatBulletBody(body.slice(2).trim());
    return { timestamp, ...formatted, raw: rawLine, kind: 'progress', source };
  }
  if (body.startsWith('📊 ')) {
    const text = body
      .slice(3)
      .trim()
      .replace(/^Result:\s*success/i, 'Finished successfully')
      .replace(/^Result:\s*error/i, 'Finished with an error');
    return {
      timestamp,
      icon: '📊',
      text,
      raw: rawLine,
      kind: 'result',
      source,
    };
  }
  if (body.startsWith('❌ ')) {
    return {
      timestamp,
      icon: '❌',
      text: body.slice(2).trim(),
      raw: rawLine,
      kind: 'error',
      source,
    };
  }
  if (body.startsWith('⚠️ ')) {
    const inner = body.slice(3).trim();
    const formatted = /\((failed|error)\)$/i.test(inner)
      ? formatToolResultBody(inner, true)
      : { icon: '⚠️', text: inner };
    return { timestamp, ...formatted, raw: rawLine, kind: 'warning', source };
  }
  if (body.startsWith('✅ ')) {
    return {
      timestamp,
      icon: '✅',
      text: body.slice(2).trim(),
      raw: rawLine,
      kind: 'result',
      source,
    };
  }
  if (
    body.startsWith('🛑 ') ||
    body.startsWith('⏸️ ') ||
    body.startsWith('🔄 ') ||
    body.startsWith('⏳ ')
  ) {
    const spaceIdx = body.indexOf(' ');
    const icon = spaceIdx > 0 ? body.slice(0, spaceIdx) : '•';
    const text = spaceIdx > 0 ? body.slice(spaceIdx + 1).trim() : body;
    return { timestamp, icon, text, raw: rawLine, kind: 'progress', source };
  }
  if (body.startsWith('💬 ')) {
    return {
      timestamp,
      icon: '💬',
      text: body.slice(3).trim(),
      raw: rawLine,
      kind: 'text',
      source,
    };
  }

  return {
    timestamp,
    icon: '',
    text: body,
    raw: rawLine,
    kind: 'text',
    source,
  };
};

export const formatReadableActivity = (activity: string): string => {
  const trimmed = activity.trim();
  if (!trimmed) return '';
  if (/^step_update$/i.test(trimmed)) return 'Updating progress...';
  if (trimmed.startsWith('Running ')) {
    return formatToolUseBody(trimmed.slice('Running '.length).trim()).text;
  }
  if (/^[a-z0-9_-]+$/i.test(trimmed) && /[_-]/.test(trimmed)) {
    return humanizeToken(trimmed);
  }
  return trimmed;
};

export const collapseConsecutiveLogEntries = (
  entries: ReadableLogEntry[],
): ReadableLogEntry[] => {
  const collapsed: ReadableLogEntry[] = [];
  entries.forEach((entry) => {
    const prev = collapsed[collapsed.length - 1];
    if (
      prev &&
      prev.kind !== 'text' &&
      prev.source === entry.source &&
      prev.kind === entry.kind &&
      prev.icon === entry.icon &&
      prev.text === entry.text
    ) {
      prev.count = (prev.count ?? 1) + (entry.count ?? 1);
      if (entry.timestamp) prev.timestamp = entry.timestamp;
      prev.raw = entry.raw;
    } else {
      collapsed.push({ ...entry });
    }
  });
  return collapsed;
};

export const parseReadableLogBlock = (text: string): ReadableLogEntry[] => {
  const entries: ReadableLogEntry[] = [];
  text.split('\n').forEach((line) => {
    const parsed = formatReadableLogLine(line);
    if (parsed) entries.push(parsed);
  });
  return collapseConsecutiveLogEntries(entries);
};
