import path from 'node:path';
import type { AgentProgress, AgentProgressPhase, AgentTaskMode } from '../shared/types.js';
import { getAgentProgressSummary } from '../shared/progress.js';
import { extractExplicitPrUrl, parseGithubPrUrl } from './pr-sync.js';

const MAX_LOG_LENGTH = 8000;
const TRUNCATED_LOG_TAIL = 7500;
const MAX_RECENT_STEPS = 10;
const PR_SCAN_OVERLAP_CHARS = 512;
const HEADLESS_PERMISSION_DENIED_RE =
  /no output produced\s*[—-]\s*a tool required the\s+["']?[^"'\n]+["']?\s+permission/i;

// eslint-disable-next-line no-control-regex
const ANSI_CSI_RE = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;
// eslint-disable-next-line no-control-regex
const ANSI_OSC_RE = /\x1b\][^\x07]*(?:\x07|\x1b\\)/g;

export interface AgentInvocation {
  cmd: string;
  args: string[];
  streamFormat: 'stream-json' | 'text';
}

export interface ParsedProgressEvent {
  phase?: AgentProgressPhase;
  activity?: string;
  step?: string;
  logText?: string;
  isDelta?: boolean;
  isStructured: boolean;
}

export function stripAnsi(text: string): string {
  return text.replace(ANSI_OSC_RE, '').replace(ANSI_CSI_RE, '');
}

function truncateSingleLine(text: string, maxLen: number): string {
  const collapsed = text.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= maxLen) return collapsed;
  return `${collapsed.slice(0, Math.max(0, maxLen - 1))}…`;
}

function formatClock(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function findOutputFormat(args: string[]): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--output-format' && i + 1 < args.length) {
      return args[i + 1];
    }
    if (arg.startsWith('--output-format=')) {
      return arg.slice('--output-format='.length);
    }
  }
  return undefined;
}

function hasFlag(args: string[], names: string[]): boolean {
  return args.some((arg) =>
    names.some((name) => arg === name || arg.startsWith(`${name}=`)),
  );
}

export function buildAgentInvocation(agentCommand: string, prompt: string): AgentInvocation {
  const parts = agentCommand.trim().split(/\s+/).filter(Boolean);
  const [cmd = '', ...baseArgs] = parts;
  const bin = path.basename(cmd).replace(/\.(exe|cmd|bat)$/i, '').toLowerCase();
  const existingFormat = findOutputFormat(baseArgs);

  if (bin === 'agy' && hasFlag(baseArgs, ['-p', '--print', '--prompt'])) {
    if (!existingFormat) {
      // Place --output-format before -p so -p still consumes the trailing prompt argument.
      return {
        cmd,
        args: ['--output-format', 'stream-json', ...baseArgs, prompt],
        streamFormat: 'stream-json',
      };
    }
    return {
      cmd,
      args: [...baseArgs, prompt],
      streamFormat: existingFormat === 'stream-json' ? 'stream-json' : 'text',
    };
  }

  if (bin === 'claude' && hasFlag(baseArgs, ['-p', '--print'])) {
    if (!existingFormat) {
      const extra = ['--output-format', 'stream-json'];
      if (!hasFlag(baseArgs, ['--verbose'])) {
        extra.push('--verbose');
      }
      return {
        cmd,
        args: [...extra, ...baseArgs, prompt],
        streamFormat: 'stream-json',
      };
    }
    return {
      cmd,
      args: [...baseArgs, prompt],
      streamFormat: existingFormat === 'stream-json' ? 'stream-json' : 'text',
    };
  }

  return {
    cmd,
    args: [...baseArgs, prompt],
    streamFormat: existingFormat === 'stream-json' ? 'stream-json' : 'text',
  };
}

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

export function summarizeToolTarget(params: unknown): string {
  if (typeof params === 'string') {
    return truncateSingleLine(params, 80);
  }
  if (!params || typeof params !== 'object') {
    return '';
  }

  const record = params as Record<string, unknown>;
  for (const key of PREFERRED_PARAM_KEYS) {
    const val = record[key];
    if (typeof val === 'string' && val.trim()) {
      return truncateSingleLine(val, 80);
    }
  }

  for (const val of Object.values(record)) {
    if (typeof val === 'string' && val.trim()) {
      return truncateSingleLine(val, 80);
    }
  }

  return '';
}

function formatStatsSummary(obj: Record<string, unknown>): string {
  const stats = (obj.stats ?? obj.usage) as Record<string, unknown> | undefined;
  const parts: string[] = [];

  if (stats && typeof stats === 'object') {
    const inputTokens =
      typeof stats.input_tokens === 'number'
        ? stats.input_tokens
        : typeof stats.prompt_tokens === 'number'
          ? stats.prompt_tokens
          : undefined;
    const outputTokens =
      typeof stats.output_tokens === 'number'
        ? stats.output_tokens
        : typeof stats.completion_tokens === 'number'
          ? stats.completion_tokens
          : undefined;
    if (inputTokens !== undefined || outputTokens !== undefined) {
      parts.push(`tokens: ${inputTokens ?? 0} in / ${outputTokens ?? 0} out`);
    }
  }

  const durationMs =
    typeof obj.duration_ms === 'number'
      ? obj.duration_ms
      : typeof stats?.duration_ms === 'number'
        ? stats.duration_ms
        : undefined;
  if (durationMs !== undefined && durationMs >= 0) {
    parts.push(`${(durationMs / 1000).toFixed(1)}s`);
  }

  const cost =
    typeof obj.total_cost_usd === 'number'
      ? obj.total_cost_usd
      : typeof stats?.total_cost_usd === 'number'
        ? stats.total_cost_usd
        : undefined;
  if (cost !== undefined && cost > 0) {
    parts.push(`$${cost.toFixed(4)}`);
  }

  return parts.length > 0 ? ` (${parts.join(', ')})` : '';
}

function parseJsonEvent(
  obj: Record<string, unknown>,
  ts: string,
): ParsedProgressEvent | null {
  const type = typeof obj.type === 'string' ? obj.type : undefined;
  const subtype = typeof obj.subtype === 'string' ? obj.subtype : undefined;

  if (type === 'init' || (type === 'system' && subtype === 'init')) {
    const model = typeof obj.model === 'string' && obj.model ? obj.model : undefined;
    const label = model ? `Session started (${model})` : 'Session started';
    return {
      phase: 'starting',
      activity: label,
      step: `[${ts}] 🚀 ${label}`,
      logText: `[${ts}] 🚀 ${label}\n`,
      isStructured: true,
    };
  }

  if (type === 'tool_use') {
    const toolName =
      (typeof obj.tool_name === 'string' && obj.tool_name) ||
      (typeof obj.name === 'string' && obj.name) ||
      'tool';
    const target = summarizeToolTarget(obj.parameters ?? obj.input ?? obj.args);
    const summary = target ? `${toolName}: ${target}` : toolName;
    return {
      phase: 'tool_use',
      activity: `Running ${summary}`,
      step: `[${ts}] 🔧 ${summary}`,
      logText: `[${ts}] 🔧 ${summary}\n`,
      isStructured: true,
    };
  }

  if (type === 'tool_result') {
    const toolName =
      (typeof obj.tool_name === 'string' && obj.tool_name) ||
      (typeof obj.name === 'string' && obj.name) ||
      '';
    const isError = Boolean(obj.is_error || obj.status === 'error' || obj.error);
    const statusText = isError
      ? 'failed'
      : typeof obj.status === 'string' && obj.status
        ? obj.status
        : 'done';
    const label = toolName ? `${toolName} (${statusText})` : `Tool ${statusText}`;
    const icon = isError ? '⚠️' : '📎';
    return {
      phase: isError ? 'error' : 'thinking',
      activity: isError ? `${label}` : `${label} — waiting for LLM...`,
      step: `[${ts}] ${icon} ${label}`,
      logText: `[${ts}] ${icon} ${label}\n`,
      isStructured: true,
    };
  }

  if (type === 'thinking' || type === 'thought') {
    const raw =
      (typeof obj.thinking === 'string' && obj.thinking) ||
      (typeof obj.thought === 'string' && obj.thought) ||
      (typeof obj.text === 'string' && obj.text) ||
      (typeof obj.content === 'string' && obj.content) ||
      '';
    const snippet = raw ? truncateSingleLine(raw, 100) : '';
    const isDelta = Boolean(obj.delta);
    return {
      phase: 'thinking',
      activity: snippet ? `Thinking: ${snippet}` : 'LLM is thinking...',
      step: isDelta ? undefined : `[${ts}] 💭 ${snippet || 'Thinking...'}`,
      logText: isDelta ? undefined : `[${ts}] 💭 ${truncateSingleLine(raw || 'Thinking...', 180)}\n`,
      isDelta,
      isStructured: true,
    };
  }

  if (type === 'assistant') {
    const message = obj.message as Record<string, unknown> | undefined;
    const content = message?.content ?? obj.content;
    if (typeof content === 'string' && content.trim()) {
      const snippet = truncateSingleLine(content, 90);
      return {
        phase: 'responding',
        activity: `Responding: ${snippet}`,
        step: `[${ts}] 💬 ${snippet}`,
        logText: `${content.trimEnd()}\n`,
        isStructured: true,
      };
    }

    if (Array.isArray(content)) {
      const toolSummaries: string[] = [];
      const textParts: string[] = [];
      const thinkingParts: string[] = [];

      for (const block of content) {
        if (!block || typeof block !== 'object') continue;
        const b = block as Record<string, unknown>;
        if (b.type === 'tool_use') {
          const name = typeof b.name === 'string' ? b.name : 'tool';
          const target = summarizeToolTarget(b.input ?? b.parameters ?? b.args);
          toolSummaries.push(target ? `${name}: ${target}` : name);
        } else if (b.type === 'text' && typeof b.text === 'string' && b.text.trim()) {
          textParts.push(b.text.trimEnd());
        } else if (
          (b.type === 'thinking' || b.type === 'thought') &&
          typeof (b.thinking ?? b.text) === 'string'
        ) {
          const thought = String(b.thinking ?? b.text).trim();
          if (thought) thinkingParts.push(thought);
        }
      }

      const logLines: string[] = [];
      if (thinkingParts.length > 0 && toolSummaries.length === 0 && textParts.length === 0) {
        const snippet = truncateSingleLine(thinkingParts.join(' '), 100);
        return {
          phase: 'thinking',
          activity: `Thinking: ${snippet}`,
          step: `[${ts}] 💭 ${snippet}`,
          logText: `[${ts}] 💭 ${truncateSingleLine(thinkingParts.join(' '), 180)}\n`,
          isStructured: true,
        };
      }

      for (const toolSummary of toolSummaries) {
        logLines.push(`[${ts}] 🔧 ${toolSummary}`);
      }
      if (textParts.length > 0) {
        logLines.push(textParts.join('\n'));
      }

      if (toolSummaries.length > 0) {
        const latestTool = toolSummaries[toolSummaries.length - 1];
        return {
          phase: 'tool_use',
          activity: `Running ${latestTool}`,
          step: `[${ts}] 🔧 ${latestTool}`,
          logText: `${logLines.join('\n')}\n`,
          isStructured: true,
        };
      }

      if (textParts.length > 0) {
        const combined = textParts.join('\n');
        const snippet = truncateSingleLine(combined, 90);
        return {
          phase: 'responding',
          activity: `Responding: ${snippet}`,
          step: `[${ts}] 💬 ${snippet}`,
          logText: `${combined}\n`,
          isStructured: true,
        };
      }
    }

    return null;
  }

  if (type === 'user') {
    const message = obj.message as Record<string, unknown> | undefined;
    const content = message?.content;
    if (Array.isArray(content)) {
      const results = content.filter(
        (b): b is Record<string, unknown> =>
          Boolean(b && typeof b === 'object' && (b as Record<string, unknown>).type === 'tool_result'),
      );
      if (results.length > 0) {
        const hasErr = results.some((r) => Boolean(r.is_error));
        const label =
          results.length === 1
            ? hasErr
              ? 'Tool failed'
              : 'Tool finished'
            : `${results.length} tool results (${hasErr ? 'with errors' : 'ok'})`;
        return {
          phase: hasErr ? 'error' : 'thinking',
          activity: `${label} — waiting for LLM...`,
          step: `[${ts}] ${hasErr ? '⚠️' : '📎'} ${label}`,
          logText: `[${ts}] ${hasErr ? '⚠️' : '📎'} ${label}\n`,
          isStructured: true,
        };
      }
    }
    return null;
  }

  if (type === 'message') {
    if (obj.role === 'user') return null;
    const text =
      (typeof obj.content === 'string' && obj.content) ||
      (typeof obj.text === 'string' && obj.text) ||
      '';
    if (!text) return null;
    const isDelta = Boolean(obj.delta);
    const snippet = truncateSingleLine(text, 90);
    return {
      phase: 'responding',
      activity: snippet ? `Responding: ${snippet}` : 'Writing response...',
      step: !isDelta && snippet ? `[${ts}] 💬 ${snippet}` : undefined,
      logText: isDelta ? text : `${text.trimEnd()}\n`,
      isDelta,
      isStructured: true,
    };
  }

  if (type === 'content_block_start') {
    const block = obj.content_block as Record<string, unknown> | undefined;
    if (block?.type === 'tool_use') {
      const name = typeof block.name === 'string' ? block.name : 'tool';
      return {
        phase: 'tool_use',
        activity: `Running ${name}`,
        step: `[${ts}] 🔧 ${name}`,
        logText: `[${ts}] 🔧 ${name}\n`,
        isStructured: true,
      };
    }
    if (block?.type === 'thinking') {
      return {
        phase: 'thinking',
        activity: 'LLM is thinking...',
        step: `[${ts}] 💭 Thinking...`,
        isStructured: true,
      };
    }
    return null;
  }

  if (type === 'content_block_delta') {
    const delta = obj.delta as Record<string, unknown> | undefined;
    if (delta?.type === 'text_delta' && typeof delta.text === 'string') {
      const snippet = truncateSingleLine(delta.text, 90);
      return {
        phase: 'responding',
        activity: snippet ? `Responding: ${snippet}` : 'Writing response...',
        logText: delta.text,
        isDelta: true,
        isStructured: true,
      };
    }
    if (delta?.type === 'thinking_delta') {
      return {
        phase: 'thinking',
        activity: 'LLM is thinking...',
        isDelta: true,
        isStructured: true,
      };
    }
    return null;
  }

  if (type === 'result') {
    const isError = Boolean(obj.is_error || obj.status === 'error' || subtype === 'error');
    const statusLabel = isError ? 'error' : typeof obj.status === 'string' ? obj.status : subtype ?? 'success';
    const statsSummary = formatStatsSummary(obj);
    const resultText =
      (typeof obj.result === 'string' && obj.result.trim()) ||
      (typeof obj.response === 'string' && obj.response.trim()) ||
      (typeof obj.text === 'string' && obj.text.trim()) ||
      '';
    const summaryLine = `[${ts}] 📊 Result: ${statusLabel}${statsSummary}`;
    const logText = resultText ? `${resultText}\n${summaryLine}\n` : `${summaryLine}\n`;
    return {
      phase: isError ? 'error' : 'completed',
      activity: `Result: ${statusLabel}${statsSummary}`,
      step: summaryLine,
      logText,
      isStructured: true,
    };
  }

  if (type === 'error') {
    const nested = obj.error as Record<string, unknown> | string | undefined;
    const message =
      (typeof obj.message === 'string' && obj.message) ||
      (typeof nested === 'string' && nested) ||
      (nested && typeof nested === 'object' && typeof nested.message === 'string' && nested.message) ||
      'Unknown error';
    const snippet = truncateSingleLine(message, 100);
    return {
      phase: 'error',
      activity: `Error: ${snippet}`,
      step: `[${ts}] ❌ ${snippet}`,
      logText: `[${ts}] ❌ Error: ${message}\n`,
      isStructured: true,
    };
  }

  // Generic structured JSON event with recognizable type/event/message fields.
  const eventLabel = type ?? (typeof obj.event === 'string' ? obj.event : undefined);
  const msg =
    (typeof obj.message === 'string' && obj.message) ||
    (typeof obj.text === 'string' && obj.text) ||
    (typeof obj.status === 'string' && obj.status) ||
    '';
  if (eventLabel || msg) {
    const label = eventLabel && msg
      ? `${eventLabel}: ${truncateSingleLine(msg, 90)}`
      : truncateSingleLine(eventLabel || msg, 90);
    return {
      phase: 'running',
      activity: label,
      step: `[${ts}] • ${label}`,
      logText: `[${ts}] • ${label}\n`,
      isStructured: true,
    };
  }

  return null;
}

export function parseProgressLine(
  rawLine: string,
  source: 'stdout' | 'stderr',
  now: Date = new Date(),
): ParsedProgressEvent | null {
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
}

export interface AgentProgressTrackerOptions {
  pid?: number;
  runId?: string;
  mode: AgentTaskMode;
  command: string;
  streamFormat: 'stream-json' | 'text';
  initialLog: string;
  initialActivity?: string;
  now?: Date;
}

export class AgentProgressTracker {
  private progress: AgentProgress;
  private baseLog: string;
  private statusFooter = '';
  private stdoutBuf = '';
  private stderrBuf = '';
  private lastDeltaEndedWithoutNewline = false;
  private scanTail = '';
  private detectedExplicitPrUrl?: string;
  private detectedAnyPrUrl?: string;
  private headlessPermissionDenied = false;

  constructor(options: AgentProgressTrackerOptions) {
    const startIso = (options.now ?? new Date()).toISOString();
    const initialActivity = options.initialActivity ?? 'Starting agent process...';
    this.progress = {
      pid: options.pid,
      runId: options.runId,
      mode: options.mode,
      command: options.command,
      streamFormat: options.streamFormat,
      startedAt: startIso,
      lastActivityAt: startIso,
      lastHeartbeatAt: startIso,
      phase: 'starting',
      currentActivity: initialActivity,
      eventCount: 0,
      outputBytes: 0,
      recentSteps: [`[${formatClock(options.now ?? new Date())}] 🚀 ${initialActivity}`],
    };
    this.baseLog = options.initialLog;
  }

  setPid(pid: number | undefined): void {
    this.progress.pid = pid;
  }

  markReattached(now: Date = new Date()): void {
    const iso = now.toISOString();
    this.progress.reattachedAt = iso;
    this.progress.lastHeartbeatAt = iso;
    this.pushStep(`[${formatClock(now)}] 🔄 Reattached after server reload`);
  }

  private scanTextForSignals(text: string): void {
    if (!text) return;
    const scanWindow = this.scanTail + text;
    if (!this.headlessPermissionDenied && HEADLESS_PERMISSION_DENIED_RE.test(scanWindow)) {
      this.headlessPermissionDenied = true;
    }
    const explicit = extractExplicitPrUrl(scanWindow);
    if (explicit) {
      this.detectedExplicitPrUrl = explicit;
      this.detectedAnyPrUrl = explicit;
    } else {
      const bare = parseGithubPrUrl(scanWindow)?.canonicalUrl;
      if (bare) {
        this.detectedAnyPrUrl = bare;
      }
    }
    this.scanTail = scanWindow.slice(-PR_SCAN_OVERLAP_CHARS);
  }

  getDetectedExplicitPrUrl(): string | undefined {
    return this.detectedExplicitPrUrl;
  }

  getDetectedPrUrl(): string | undefined {
    return this.detectedExplicitPrUrl ?? this.detectedAnyPrUrl;
  }

  hasHeadlessPermissionDenial(): boolean {
    return this.headlessPermissionDenied;
  }

  private appendBaseLog(text: string): void {
    if (!text) return;
    this.baseLog += text;
    if (this.baseLog.length > MAX_LOG_LENGTH) {
      this.baseLog = '...(truncated)\n' + this.baseLog.slice(-TRUNCATED_LOG_TAIL);
    }
  }

  private pushStep(step: string): void {
    if (!step) return;
    const prev = this.progress.recentSteps[this.progress.recentSteps.length - 1];
    if (prev === step) return;
    this.progress.recentSteps.push(step);
    if (this.progress.recentSteps.length > MAX_RECENT_STEPS) {
      this.progress.recentSteps.splice(0, this.progress.recentSteps.length - MAX_RECENT_STEPS);
    }
  }

  private handleLine(line: string, source: 'stdout' | 'stderr', now: Date): boolean {
    const event = parseProgressLine(line, source, now);
    if (!event) return false;

    this.progress.eventCount += 1;
    if (event.phase) {
      this.progress.phase = event.phase;
    }
    if (event.activity) {
      this.progress.currentActivity = event.activity;
    }
    if (event.step) {
      this.pushStep(event.step);
    }
    if (event.logText) {
      this.scanTextForSignals(event.logText);
      if (this.lastDeltaEndedWithoutNewline && !event.isDelta) {
        this.appendBaseLog('\n');
        this.lastDeltaEndedWithoutNewline = false;
      }
      this.appendBaseLog(event.logText);
      if (event.isDelta) {
        this.lastDeltaEndedWithoutNewline = !event.logText.endsWith('\n');
      } else {
        this.lastDeltaEndedWithoutNewline = false;
      }
    }
    return true;
  }

  onChunk(
    source: 'stdout' | 'stderr',
    chunk: Buffer | string,
    now: Date = new Date(),
  ): { updated: boolean } {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
    if (buf.length === 0) return { updated: false };

    const iso = now.toISOString();
    this.progress.outputBytes += buf.length;
    this.progress.lastActivityAt = iso;
    this.progress.lastHeartbeatAt = iso;
    this.statusFooter = '';

    const text = buf.toString('utf8');
    this.scanTextForSignals(text);
    const combined = (source === 'stdout' ? this.stdoutBuf : this.stderrBuf) + text;
    const lines = combined.split('\n');
    const remainder = lines.pop() ?? '';

    if (source === 'stdout') {
      this.stdoutBuf = remainder;
    } else {
      this.stderrBuf = remainder;
    }

    for (const line of lines) {
      this.handleLine(line, source, now);
    }

    return { updated: true };
  }

  flush(now: Date = new Date()): void {
    if (this.stdoutBuf) {
      const remaining = this.stdoutBuf;
      this.stdoutBuf = '';
      this.handleLine(remaining, 'stdout', now);
    }
    if (this.stderrBuf) {
      const remaining = this.stderrBuf;
      this.stderrBuf = '';
      this.handleLine(remaining, 'stderr', now);
    }
    if (this.lastDeltaEndedWithoutNewline) {
      this.appendBaseLog('\n');
      this.lastDeltaEndedWithoutNewline = false;
    }
  }

  onHeartbeat(now: Date = new Date()): void {
    this.progress.lastHeartbeatAt = now.toISOString();
    const summary = getAgentProgressSummary(this.progress, 'running', now.getTime());
    const ts = formatClock(now);
    const pidPart = this.progress.pid ? `, PID ${this.progress.pid}` : '';

    if (summary.health === 'possibly_stuck') {
      this.statusFooter = `\n⚠️ [${ts}] Still running — no output for ${summary.idleLabel} (elapsed ${summary.elapsedLabel}${pidPart}) — may be stuck`;
    } else if (summary.health === 'quiet' || summary.idleMs >= 5000) {
      this.statusFooter = `\n⏳ [${ts}] Still running (elapsed ${summary.elapsedLabel}, last output ${summary.idleLabel} ago${pidPart})`;
    } else {
      this.statusFooter = `\n⏳ [${ts}] Active (elapsed ${summary.elapsedLabel}, ${this.progress.eventCount} events${pidPart})`;
    }
  }

  finalize(
    outcome: 'completed' | 'stopped' | 'error',
    summaryText: string,
    now: Date = new Date(),
  ): void {
    this.flush(now);
    this.statusFooter = '';
    const iso = now.toISOString();
    this.progress.phase = outcome;
    this.progress.currentActivity = summaryText;
    this.progress.lastHeartbeatAt = iso;
    this.progress.finishedAt = iso;
    const icon = outcome === 'completed' ? '✅' : outcome === 'stopped' ? '🛑' : '❌';
    this.pushStep(`[${formatClock(now)}] ${icon} ${summaryText}`);
  }

  getCommentText(): string {
    return this.baseLog + this.statusFooter;
  }

  getSnapshot(): AgentProgress {
    return {
      ...this.progress,
      recentSteps: [...this.progress.recentSteps],
    };
  }
}
