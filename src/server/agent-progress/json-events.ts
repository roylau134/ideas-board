import { parseAgyEvent } from './agy-events.js';
import {
  isNoisyProtocolEvent,
  parseFallbackJsonEvent,
  parseStepUpdateEvent,
} from './humanize.js';
import {
  summarizeToolTarget,
  truncateSingleLine,
  type ParsedProgressEvent,
} from './text-utils.js';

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

function parseAssistantEvent(
  obj: Record<string, unknown>,
  ts: string,
): ParsedProgressEvent | null {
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

  if (!Array.isArray(content)) return null;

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
    } else if (
      b.type === 'text' &&
      typeof b.text === 'string' &&
      b.text.trim()
    ) {
      textParts.push(b.text.trimEnd());
    } else if (
      (b.type === 'thinking' || b.type === 'thought') &&
      typeof (b.thinking ?? b.text) === 'string'
    ) {
      const thought = String(b.thinking ?? b.text).trim();
      if (thought) thinkingParts.push(thought);
    }
  }

  if (
    thinkingParts.length > 0 &&
    toolSummaries.length === 0 &&
    textParts.length === 0
  ) {
    const snippet = truncateSingleLine(thinkingParts.join(' '), 100);
    return {
      phase: 'thinking',
      activity: `Thinking: ${snippet}`,
      step: `[${ts}] 💭 ${snippet}`,
      logText: `[${ts}] 💭 ${truncateSingleLine(thinkingParts.join(' '), 180)}\n`,
      isStructured: true,
    };
  }

  const logLines: string[] = [];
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

  return null;
}

export function parseJsonEvent(
  obj: Record<string, unknown>,
  ts: string,
): ParsedProgressEvent | null {
  const type = typeof obj.type === 'string' ? obj.type : undefined;
  const subtype = typeof obj.subtype === 'string' ? obj.subtype : undefined;

  if (!type && typeof obj.event === 'string') {
    const agyParsed = parseAgyEvent(obj.event, obj, ts);
    if (agyParsed.handled) {
      return agyParsed.event;
    }
  }

  if (type === 'init' || (type === 'system' && subtype === 'init')) {
    const model =
      typeof obj.model === 'string' && obj.model ? obj.model : undefined;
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
    const isError = Boolean(
      obj.is_error || obj.status === 'error' || obj.error,
    );
    const statusText = isError
      ? 'failed'
      : typeof obj.status === 'string' && obj.status
        ? obj.status
        : 'done';
    const label = toolName
      ? `${toolName} (${statusText})`
      : `Tool ${statusText}`;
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
      logText: isDelta
        ? undefined
        : `[${ts}] 💭 ${truncateSingleLine(raw || 'Thinking...', 180)}\n`,
      isDelta,
      isStructured: true,
    };
  }

  if (type === 'assistant') {
    return parseAssistantEvent(obj, ts);
  }

  if (type === 'user') {
    const message = obj.message as Record<string, unknown> | undefined;
    const content = message?.content;
    if (Array.isArray(content)) {
      const results = content.filter((b): b is Record<string, unknown> =>
        Boolean(
          b &&
          typeof b === 'object' &&
          (b as Record<string, unknown>).type === 'tool_result',
        ),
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
    const isError = Boolean(
      obj.is_error || obj.status === 'error' || subtype === 'error',
    );
    const statusLabel = isError
      ? 'error'
      : typeof obj.status === 'string'
        ? obj.status
        : (subtype ?? 'success');
    const statsSummary = formatStatsSummary(obj);
    const resultText =
      (typeof obj.result === 'string' && obj.result.trim()) ||
      (typeof obj.response === 'string' && obj.response.trim()) ||
      (typeof obj.text === 'string' && obj.text.trim()) ||
      '';
    const summaryLine = `[${ts}] 📊 Result: ${statusLabel}${statsSummary}`;
    const logText = resultText
      ? `${resultText}\n${summaryLine}\n`
      : `${summaryLine}\n`;
    return {
      phase: isError ? 'error' : 'completed',
      activity: `Result: ${statusLabel}${statsSummary}`,
      step: summaryLine,
      logText,
      resultText: resultText || undefined,
      isStructured: true,
    };
  }

  if (type === 'error') {
    const nested = obj.error as Record<string, unknown> | string | undefined;
    const message =
      (typeof obj.message === 'string' && obj.message) ||
      (typeof nested === 'string' && nested) ||
      (nested &&
        typeof nested === 'object' &&
        typeof nested.message === 'string' &&
        nested.message) ||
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

  const eventLabel =
    type ?? (typeof obj.event === 'string' ? obj.event : undefined);
  if (isNoisyProtocolEvent(eventLabel, obj)) return null;
  return (
    parseStepUpdateEvent(eventLabel, obj, ts) ??
    parseFallbackJsonEvent(eventLabel, obj, ts)
  );
}
