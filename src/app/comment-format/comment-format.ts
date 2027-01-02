import type { Comment } from '../../shared/types';
import {
  collapseConsecutiveLogEntries,
  formatReadableLogLine,
  type ReadableLogEntry,
} from '../log-format/log-format';

export type CommentFilter = 'all' | 'user' | 'agent' | 'system';

export type CommentSegment =
  | { type: 'log'; entries: ReadableLogEntry[] }
  | { type: 'markdown'; content: string };

const TIMESTAMP_PREFIX_RE = /^\[\d{2}:\d{2}:\d{2}\]\s*/;
const SERVER_PREFIX_RE = /^\[Server\]\s*/i;

const LOG_ICON_PREFIXES = [
  '🚀 ',
  '🤖 ',
  '▶️ ',
  '🔧 ',
  '📎 ',
  '💭 ',
  '📋 ',
  '• ',
  '📊 ',
  '❌ ',
  '⚠️ ',
  '✅ ',
  '🛑 ',
  '⏸️ ',
  '🔄 ',
  '⏳ ',
  '💬 ',
];

export function isStructuredLogLine(rawLine: string): boolean {
  const trimmed = rawLine.trim();
  if (!trimmed) return false;
  if (SERVER_PREFIX_RE.test(trimmed)) return true;
  if (TIMESTAMP_PREFIX_RE.test(trimmed)) return true;
  return LOG_ICON_PREFIXES.some((prefix) => trimmed.startsWith(prefix));
}

export function segmentAgentComment(text: string): CommentSegment[] {
  const lines = text.split('\n');
  const segments: CommentSegment[] = [];
  let pendingLogEntries: ReadableLogEntry[] = [];
  let pendingMarkdownLines: string[] = [];
  let inCodeFence = false;

  const flushLogs = () => {
    if (pendingLogEntries.length > 0) {
      segments.push({
        type: 'log',
        entries: collapseConsecutiveLogEntries(pendingLogEntries),
      });
      pendingLogEntries = [];
    }
  };

  const flushMarkdown = () => {
    const joined = pendingMarkdownLines.join('\n').trim();
    if (joined) {
      segments.push({ type: 'markdown', content: joined });
    }
    pendingMarkdownLines = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();

    if (/^```/.test(trimmed)) {
      flushLogs();
      inCodeFence = !inCodeFence;
      pendingMarkdownLines.push(line);
      continue;
    }

    if (inCodeFence) {
      pendingMarkdownLines.push(line);
      continue;
    }

    if (!trimmed) {
      if (pendingMarkdownLines.length > 0) {
        pendingMarkdownLines.push(line);
      }
      continue;
    }

    if (isStructuredLogLine(line)) {
      flushMarkdown();
      const parsed = formatReadableLogLine(line);
      if (parsed) {
        pendingLogEntries.push(parsed);
      }
    } else {
      flushLogs();
      pendingMarkdownLines.push(line);
    }
  }

  flushLogs();
  flushMarkdown();

  return segments;
}

export function filterComments(
  comments: Comment[],
  filter: CommentFilter,
): Comment[] {
  if (filter === 'all') return comments;
  return comments.filter((comment) => comment.author === filter);
}

export function getCommentCounts(comments: Comment[]): {
  all: number;
  user: number;
  agent: number;
  system: number;
} {
  let user = 0;
  let agent = 0;
  let system = 0;
  for (const comment of comments) {
    if (comment.author === 'agent') {
      agent += 1;
    } else if (comment.author === 'system') {
      system += 1;
    } else {
      user += 1;
    }
  }
  return { all: comments.length, user, agent, system };
}
