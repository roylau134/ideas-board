import path from 'node:path';

export const MAX_LOG_LENGTH = 8000;
const TRUNCATED_TAIL_LENGTH = 7500;
const TRUNCATED_PREFIX = '...(truncated)\n';
const MAX_ACTIVITY_LENGTH = 100;
const MAX_PARAM_LENGTH = 80;

export function truncateLog(text: string): string {
  if (text.length <= MAX_LOG_LENGTH) return text;
  return TRUNCATED_PREFIX + text.slice(-TRUNCATED_TAIL_LENGTH);
}

export function summarizeActivityLine(text: string, maxLen = MAX_ACTIVITY_LENGTH): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1)}…`;
}

function getLastNonEmptyLine(text: string): string {
  const lines = text.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const trimmed = lines[i].trim();
    if (trimmed) return trimmed;
  }
  return '';
}

function hasOutputFormatFlag(args: string[]): string | undefined {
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

export function resolveAgentArgs(
  cmd: string,
  baseArgs: string[],
): { args: string[]; isStreamJson: boolean } {
  const binary = path.basename(cmd).toLowerCase();
  const isAgy = binary === 'agy' || binary === 'agy.exe';
  const existingFormat = hasOutputFormatFlag(baseArgs);

  if (existingFormat === 'stream-json') {
    return { args: [...baseArgs], isStreamJson: true };
  }

  if (existingFormat) {
    return { args: [...baseArgs], isStreamJson: false };
  }

  const isPrintMode = baseArgs.some((a) => a === '-p' || a === '--print' || a === '--prompt');
  if (isAgy && isPrintMode) {
    return {
      args: [...baseArgs, '--output-format', 'stream-json'],
      isStreamJson: true,
    };
  }

  return { args: [...baseArgs], isStreamJson: false };
}

function shortenValue(key: string, value: string): string {
  const compact = value.replace(/\s+/g, ' ').trim();
  if (key.toLowerCase().includes('path') && compact.includes('/')) {
    const parts = compact.split('/').filter(Boolean);
    if (parts.length > 2) {
      return summarizeActivityLine(parts.slice(-2).join('/'), MAX_PARAM_LENGTH);
    }
  }
  return summarizeActivityLine(compact, MAX_PARAM_LENGTH);
}

const PREFERRED_PARAM_KEYS = [
  'CommandLine',
  'command',
  'Path',
  'path',
  'query',
  'Query',
  'Target',
  'url',
  'Url',
  'toolSummary',
  'Description',
  'Pattern',
  'Prompt',
  'prompt',
];

function summarizeToolParams(params: unknown): string {
  if (!params || typeof params !== 'object') return '';
  const record = params as Record<string, unknown>;

  for (const key of PREFERRED_PARAM_KEYS) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) {
      return shortenValue(key, value);
    }
  }

  for (const [key, value] of Object.entries(record)) {
    if (typeof value === 'string' && value.trim()) {
      return shortenValue(key, value);
    }
  }

  return '';
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

export interface ProgressSnapshot {
  activity: string;
  log: string;
  model?: string;
  conversationId?: string;
}

export class StreamProgressParser {
  private readonly isStreamJson: boolean;
  private lineBuffer = '';
  private log = '';
  private activity: string;
  private model?: string;
  private conversationId?: string;
  private sawAgentResponse = false;
  private seenToolSteps = new Set<number>();
  private seenToolErrors = new Set<number>();
  private seenSubagentSteps = new Set<number>();
  private pendingResponseLine = '';

  constructor(options: { isStreamJson: boolean; initialActivity?: string }) {
    this.isStreamJson = options.isStreamJson;
    this.activity = options.initialActivity ?? 'Starting agent...';
  }

  getSnapshot(): ProgressSnapshot {
    return {
      activity: this.activity,
      log: this.log,
      ...(this.model ? { model: this.model } : {}),
      ...(this.conversationId ? { conversationId: this.conversationId } : {}),
    };
  }

  pushStdout(chunk: string): boolean {
    if (!chunk) return false;

    if (!this.isStreamJson) {
      this.appendLog(chunk);
      const lastLine = getLastNonEmptyLine(this.log);
      if (lastLine) {
        this.activity = summarizeActivityLine(lastLine);
      }
      return true;
    }

    this.lineBuffer += chunk;
    let changed = false;

    let newlineIdx = this.lineBuffer.indexOf('\n');
    while (newlineIdx !== -1) {
      const line = this.lineBuffer.slice(0, newlineIdx);
      this.lineBuffer = this.lineBuffer.slice(newlineIdx + 1);
      if (this.processLine(line)) {
        changed = true;
      }
      newlineIdx = this.lineBuffer.indexOf('\n');
    }

    return changed;
  }

  pushStderr(chunk: string): boolean {
    if (!chunk) return false;
    this.ensureTrailingNewlineIfNeeded();
    this.appendLog(chunk);
    const lastLine = getLastNonEmptyLine(chunk);
    if (lastLine) {
      this.activity = summarizeActivityLine(lastLine);
    }
    return true;
  }

  flush(): boolean {
    if (!this.lineBuffer) return false;
    const remaining = this.lineBuffer;
    this.lineBuffer = '';
    return this.processLine(remaining);
  }

  private ensureTrailingNewlineIfNeeded(): void {
    if (this.log && !this.log.endsWith('\n')) {
      this.log = truncateLog(this.log + '\n');
    }
  }

  private appendLog(text: string): void {
    this.log = truncateLog(this.log + text);
  }

  private appendResponseDelta(delta: string): void {
    if (!this.sawAgentResponse) {
      this.ensureTrailingNewlineIfNeeded();
      this.sawAgentResponse = true;
    }
    this.appendLog(delta);
    this.pendingResponseLine += delta;
    const lastLine = getLastNonEmptyLine(this.pendingResponseLine);
    if (lastLine) {
      this.activity = summarizeActivityLine(lastLine);
    }
    const nl = this.pendingResponseLine.lastIndexOf('\n');
    if (nl !== -1) {
      const tail = this.pendingResponseLine.slice(nl + 1);
      this.pendingResponseLine = tail || lastLine;
    }
  }

  private processLine(rawLine: string): boolean {
    const line = rawLine.trim();
    if (!line) return false;

    let parsed: Record<string, unknown>;
    try {
      const value = JSON.parse(line) as unknown;
      const record = asRecord(value);
      if (!record) {
        this.ensureTrailingNewlineIfNeeded();
        this.appendLog(line + '\n');
        this.activity = summarizeActivityLine(line);
        return true;
      }
      parsed = record;
    } catch {
      this.ensureTrailingNewlineIfNeeded();
      this.appendLog(line + '\n');
      this.activity = summarizeActivityLine(line);
      return true;
    }

    const eventType = typeof parsed.event === 'string' ? parsed.event : undefined;
    if (!eventType) {
      this.ensureTrailingNewlineIfNeeded();
      this.appendLog(line + '\n');
      this.activity = summarizeActivityLine(line);
      return true;
    }

    if (eventType === 'init') {
      return this.handleInit(parsed);
    }
    if (eventType === 'step_update') {
      return this.handleStepUpdate(parsed);
    }
    if (eventType === 'result') {
      return this.handleResult(parsed);
    }

    return false;
  }

  private handleInit(event: Record<string, unknown>): boolean {
    const init = asRecord(event.init);
    const convId =
      (typeof event.conversation_id === 'string' && event.conversation_id) ||
      (typeof init?.conversation_id === 'string' && init.conversation_id) ||
      undefined;
    if (convId) this.conversationId = convId;

    const model =
      (typeof init?.model === 'string' && init.model) ||
      (typeof event.model === 'string' && event.model) ||
      undefined;
    if (model) {
      this.model = model;
      this.activity = `Started with ${model}`;
      this.ensureTrailingNewlineIfNeeded();
      this.appendLog(`Model: ${model}\n`);
    } else {
      this.activity = 'Session started — waiting for first step...';
    }
    return true;
  }

  private handleStepUpdate(event: Record<string, unknown>): boolean {
    const payload = asRecord(event.step_update) ?? event;
    const stepType =
      (typeof payload.step_type === 'string' && payload.step_type) ||
      (typeof event.step_type === 'string' && event.step_type) ||
      '';
    const stepIndex = typeof payload.step_index === 'number' ? payload.step_index : undefined;

    if (stepType === 'tool') {
      const toolInfo = asRecord(payload.tool_info);
      const activeTool = asRecord(payload.active_tool);
      const toolName =
        (typeof payload.tool_name === 'string' && payload.tool_name) ||
        (typeof activeTool?.name === 'string' && activeTool.name) ||
        (typeof toolInfo?.name === 'string' && toolInfo.name) ||
        'tool';
      const params = toolInfo?.parameters ?? activeTool?.arguments;
      const summary = summarizeToolParams(params);
      const label = summary ? `${toolName}: ${summary}` : toolName;
      this.activity = summarizeActivityLine(`Running ${label}`);

      let changed = true;
      if (stepIndex === undefined || !this.seenToolSteps.has(stepIndex)) {
        if (stepIndex !== undefined) this.seenToolSteps.add(stepIndex);
        this.ensureTrailingNewlineIfNeeded();
        this.appendLog(`🔧 ${label}\n`);
      }

      const errorText = typeof toolInfo?.error === 'string' ? toolInfo.error.trim() : '';
      if (errorText && (stepIndex === undefined || !this.seenToolErrors.has(stepIndex))) {
        if (stepIndex !== undefined) this.seenToolErrors.add(stepIndex);
        this.ensureTrailingNewlineIfNeeded();
        this.appendLog(`  ↳ error: ${summarizeActivityLine(errorText, 160)}\n`);
        changed = true;
      }
      return changed;
    }

    if (stepType === 'agent_response') {
      const textDelta = typeof payload.text_delta === 'string' ? payload.text_delta : '';
      if (textDelta) {
        this.appendResponseDelta(textDelta);
        return true;
      }
      const thinkingDelta =
        typeof payload.thinking_delta === 'string' ? payload.thinking_delta : '';
      if (thinkingDelta) {
        this.activity = 'Thinking...';
        return true;
      }
      return false;
    }

    if (stepType === 'subagent') {
      const role =
        (typeof payload.role === 'string' && payload.role) ||
        (typeof payload.subagent_name === 'string' && payload.subagent_name) ||
        (typeof payload.title === 'string' && payload.title) ||
        'subagent';
      this.activity = summarizeActivityLine(`Subagent: ${role}`);
      if (stepIndex === undefined || !this.seenSubagentSteps.has(stepIndex)) {
        if (stepIndex !== undefined) this.seenSubagentSteps.add(stepIndex);
        this.ensureTrailingNewlineIfNeeded();
        this.appendLog(`🤝 Subagent: ${role}\n`);
      }
      return true;
    }

    const fallbackText = typeof payload.text_delta === 'string' ? payload.text_delta : '';
    if (fallbackText) {
      this.appendResponseDelta(fallbackText);
      return true;
    }

    const fallbackThinking =
      typeof payload.thinking_delta === 'string' ? payload.thinking_delta : '';
    if (fallbackThinking) {
      this.activity = 'Thinking...';
      return true;
    }

    return false;
  }

  private handleResult(event: Record<string, unknown>): boolean {
    const result = asRecord(event.result) ?? event;
    const convId =
      (typeof event.conversation_id === 'string' && event.conversation_id) ||
      (typeof result.conversation_id === 'string' && result.conversation_id) ||
      undefined;
    if (convId && !this.conversationId) {
      this.conversationId = convId;
    }

    const status = typeof result.status === 'string' ? result.status : undefined;
    const response = typeof result.response === 'string' ? result.response : '';
    if (!this.sawAgentResponse && response.trim()) {
      this.ensureTrailingNewlineIfNeeded();
      this.appendLog(response.trimEnd() + '\n');
      this.sawAgentResponse = true;
    }

    if (status === 'ERROR') {
      const errorObj = asRecord(result.error);
      const errMsg =
        (typeof result.error === 'string' && result.error) ||
        (typeof errorObj?.message === 'string' && errorObj.message) ||
        '';
      if (errMsg) {
        this.ensureTrailingNewlineIfNeeded();
        this.appendLog(`❌ ${errMsg}\n`);
      }
      this.activity = summarizeActivityLine(errMsg || 'Agent reported an error');
    } else {
      this.activity = 'Finishing up...';
    }

    const usage = asRecord(result.usage);
    const totalTokens = typeof usage?.total_tokens === 'number' ? usage.total_tokens : undefined;
    if (totalTokens !== undefined) {
      const inputTokens =
        typeof usage?.input_tokens === 'number' ? usage.input_tokens : undefined;
      const outputTokens =
        typeof usage?.output_tokens === 'number' ? usage.output_tokens : undefined;
      const breakdown =
        inputTokens !== undefined && outputTokens !== undefined
          ? ` (in: ${inputTokens.toLocaleString()}, out: ${outputTokens.toLocaleString()})`
          : '';
      this.ensureTrailingNewlineIfNeeded();
      this.appendLog(`Tokens used: ${totalTokens.toLocaleString()}${breakdown}\n`);
    }

    return true;
  }
}
