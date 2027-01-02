import {
  summarizeToolTarget,
  truncateSingleLine,
  type ParsedProgressEvent,
} from './text-utils.js';

export interface AgyEventParseResult {
  handled: boolean;
  event: ParsedProgressEvent | null;
}

const formatAgyStatsSummary = (payload: Record<string, unknown>): string => {
  const usage = (payload.usage ?? payload.stats) as
    Record<string, unknown> | undefined;
  const parts: string[] = [];

  if (usage && typeof usage === 'object') {
    const inputTokens =
      typeof usage.input_tokens === 'number'
        ? usage.input_tokens
        : typeof usage.prompt_tokens === 'number'
          ? usage.prompt_tokens
          : undefined;
    const outputTokens =
      typeof usage.output_tokens === 'number'
        ? usage.output_tokens
        : typeof usage.completion_tokens === 'number'
          ? usage.completion_tokens
          : undefined;
    if (inputTokens !== undefined || outputTokens !== undefined) {
      parts.push(`tokens: ${inputTokens ?? 0} in / ${outputTokens ?? 0} out`);
    }
  }

  const durationSeconds =
    typeof payload.duration_seconds === 'number'
      ? payload.duration_seconds
      : typeof payload.duration_ms === 'number'
        ? payload.duration_ms / 1000
        : undefined;
  if (durationSeconds !== undefined && durationSeconds >= 0) {
    parts.push(`${durationSeconds.toFixed(1)}s`);
  }

  return parts.length > 0 ? ` (${parts.join(', ')})` : '';
};

const parseAgyStepUpdate = (
  su: Record<string, unknown>,
  ts: string,
): AgyEventParseResult => {
  const stepType =
    typeof su.step_type === 'string' ? su.step_type.toLowerCase() : '';
  const state = typeof su.state === 'string' ? su.state.toUpperCase() : '';

  if (stepType === 'user_input') {
    return { handled: true, event: null };
  }

  if (typeof su.text_delta === 'string' && su.text_delta.length > 0) {
    const snippet = truncateSingleLine(su.text_delta, 90);
    return {
      handled: true,
      event: {
        phase: 'responding',
        activity: snippet ? `Responding: ${snippet}` : 'Writing response...',
        logText: su.text_delta,
        isDelta: true,
        isStructured: true,
      },
    };
  }

  const thinkingDelta =
    typeof su.thinking_delta === 'string'
      ? su.thinking_delta
      : typeof su.thought_delta === 'string'
        ? su.thought_delta
        : undefined;
  if (thinkingDelta !== undefined) {
    const snippet = truncateSingleLine(thinkingDelta, 100);
    return {
      handled: true,
      event: {
        phase: 'thinking',
        activity: snippet ? `Thinking: ${snippet}` : 'LLM is thinking...',
        isDelta: true,
        isStructured: true,
      },
    };
  }

  const toolName =
    (typeof su.tool_name === 'string' && su.tool_name) ||
    (typeof su.name === 'string' && su.name) ||
    undefined;
  if (toolName || stepType === 'tool_use' || stepType === 'tool_call') {
    const name = toolName ?? 'tool';
    const isDone =
      state === 'DONE' ||
      state === 'COMPLETED' ||
      state === 'ERROR' ||
      state === 'FAILED';
    const isError = Boolean(
      su.is_error || su.error || state === 'ERROR' || state === 'FAILED',
    );
    if (isDone) {
      const statusText = isError ? 'failed' : 'done';
      const label = `${name} (${statusText})`;
      const icon = isError ? '⚠️' : '📎';
      return {
        handled: true,
        event: {
          phase: isError ? 'error' : 'thinking',
          activity: isError ? label : `${label} — waiting for LLM...`,
          step: `[${ts}] ${icon} ${label}`,
          logText: `[${ts}] ${icon} ${label}\n`,
          isStructured: true,
        },
      };
    }
    const target = summarizeToolTarget(su.parameters ?? su.input ?? su.args);
    const summary = target ? `${name}: ${target}` : name;
    return {
      handled: true,
      event: {
        phase: 'tool_use',
        activity: `Running ${summary}`,
        step: `[${ts}] 🔧 ${summary}`,
        logText: `[${ts}] 🔧 ${summary}\n`,
        isStructured: true,
      },
    };
  }

  const fullText =
    (typeof su.text === 'string' && su.text.trim()) ||
    (typeof su.content === 'string' && su.content.trim()) ||
    (typeof su.response === 'string' && su.response.trim()) ||
    '';
  if (fullText) {
    const snippet = truncateSingleLine(fullText, 90);
    return {
      handled: true,
      event: {
        phase: 'responding',
        activity: `Responding: ${snippet}`,
        step: `[${ts}] 💬 ${snippet}`,
        logText: `${fullText}\n`,
        isStructured: true,
      },
    };
  }

  // Metadata-only step updates (e.g. agent_response state=DONE without text_delta)
  // should not spam the log with "Updated progress".
  return { handled: true, event: null };
};

/**
 * Parses `agy --output-format stream-json` NDJSON envelopes that use `"event"`
 * (`init`, `step_update`, `result`, `error`) with nested payloads.
 */
export const parseAgyEvent = (
  eventName: string,
  obj: Record<string, unknown>,
  ts: string,
): AgyEventParseResult => {
  if (eventName === 'init') {
    const initObj =
      obj.init && typeof obj.init === 'object'
        ? (obj.init as Record<string, unknown>)
        : obj;
    const model =
      (typeof initObj.model === 'string' && initObj.model) ||
      (typeof obj.model === 'string' && obj.model) ||
      undefined;
    const label = model ? `Session started (${model})` : 'Session started';
    return {
      handled: true,
      event: {
        phase: 'starting',
        activity: label,
        step: `[${ts}] 🚀 ${label}`,
        logText: `[${ts}] 🚀 ${label}\n`,
        isStructured: true,
      },
    };
  }

  if (
    eventName === 'step_update' &&
    obj.step_update &&
    typeof obj.step_update === 'object'
  ) {
    return parseAgyStepUpdate(obj.step_update as Record<string, unknown>, ts);
  }

  if (eventName === 'result') {
    const payload =
      obj.result && typeof obj.result === 'object'
        ? (obj.result as Record<string, unknown>)
        : obj;
    const rawStatus =
      typeof payload.status === 'string' ? payload.status : 'success';
    const lowerStatus = rawStatus.toLowerCase();
    const isError = Boolean(
      payload.is_error || lowerStatus === 'error' || lowerStatus === 'failed',
    );
    const statusLabel = isError ? 'error' : lowerStatus;
    const statsSummary = formatAgyStatsSummary(payload);
    const resultText =
      (typeof payload.response === 'string' && payload.response.trim()) ||
      (typeof payload.result === 'string' && payload.result.trim()) ||
      (typeof payload.text === 'string' && payload.text.trim()) ||
      '';
    const summaryLine = `[${ts}] 📊 Result: ${statusLabel}${statsSummary}`;
    return {
      handled: true,
      event: {
        phase: isError ? 'error' : 'completed',
        activity: `Result: ${statusLabel}${statsSummary}`,
        step: summaryLine,
        logText: `${summaryLine}\n`,
        resultText: resultText || undefined,
        isStructured: true,
      },
    };
  }

  if (eventName === 'error') {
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
      handled: true,
      event: {
        phase: 'error',
        activity: `Error: ${snippet}`,
        step: `[${ts}] ❌ ${snippet}`,
        logText: `[${ts}] ❌ Error: ${message}\n`,
        isStructured: true,
      },
    };
  }

  return { handled: false, event: null };
};
