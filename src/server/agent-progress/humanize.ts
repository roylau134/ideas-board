import { truncateSingleLine, type ParsedProgressEvent } from './text-utils.js';

const NOISY_PROTOCOL_EVENTS = new Set([
  'ping',
  'heartbeat',
  'keepalive',
  'message_start',
  'message_delta',
  'message_stop',
  'content_block_stop',
]);

const STEP_UPDATE_EVENTS = new Set([
  'step_update',
  'steps_update',
  'plan_update',
  'task_update',
  'progress_update',
]);

export const humanizeIdentifier = (raw: string): string => {
  const spaced = raw
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!spaced) return '';
  return spaced.charAt(0).toUpperCase() + spaced.slice(1).toLowerCase();
};

const humanizeStatus = (status: string): string => {
  const normalized = status
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  switch (normalized) {
    case 'in_progress':
    case 'running':
    case 'active':
    case 'started':
      return 'in progress';
    case 'completed':
    case 'complete':
    case 'done':
    case 'success':
    case 'succeeded':
      return 'done';
    case 'pending':
    case 'queued':
    case 'todo':
      return 'pending';
    case 'failed':
    case 'error':
      return 'failed';
    case 'skipped':
    case 'cancelled':
    case 'canceled':
      return 'skipped';
    default:
      return status.replace(/[_-]+/g, ' ').trim();
  }
};

const pickFirstString = (
  obj: Record<string, unknown>,
  keys: string[],
): string => {
  const matchedKey = keys.find((key) => {
    const value = obj[key];
    return typeof value === 'string' && value.trim().length > 0;
  });
  return matchedKey ? (obj[matchedKey] as string).trim() : '';
};

const summarizeStepsArray = (steps: unknown[]): string | null => {
  const items = steps.filter((item): item is Record<string, unknown> =>
    Boolean(item && typeof item === 'object'),
  );
  if (items.length === 0) return null;

  const doneCount = items.filter((item) => {
    const status =
      typeof item.status === 'string' ? item.status.toLowerCase() : '';
    return status === 'done' || status === 'completed' || status === 'complete';
  }).length;

  const active = items.find((item) => {
    const status =
      typeof item.status === 'string' ? item.status.toLowerCase() : '';
    return (
      status === 'in_progress' || status === 'running' || status === 'active'
    );
  });

  if (active) {
    const title = pickFirstString(active, [
      'title',
      'name',
      'label',
      'description',
      'step',
    ]);
    if (title) {
      const progressSuffix =
        items.length > 1 ? ` (${doneCount}/${items.length} done)` : '';
      return `Working on: ${truncateSingleLine(title, 80)}${progressSuffix}`;
    }
  }

  if (doneCount === items.length) {
    return items.length === 1
      ? 'Completed step'
      : `Completed all ${items.length} steps`;
  }

  const firstTitle = pickFirstString(items[0], [
    'title',
    'name',
    'label',
    'description',
    'step',
  ]);
  if (firstTitle && items.length === 1) {
    return `Step: ${truncateSingleLine(firstTitle, 80)}`;
  }

  return doneCount > 0
    ? `Progress: ${doneCount}/${items.length} steps done`
    : `Updated plan (${items.length} steps)`;
};

export const isNoisyProtocolEvent = (
  eventType: string | undefined,
  obj: Record<string, unknown>,
): boolean => {
  if (!eventType || !NOISY_PROTOCOL_EVENTS.has(eventType)) return false;
  const msg = pickFirstString(obj, [
    'message',
    'text',
    'title',
    'summary',
    'description',
  ]);
  return !msg;
};

export const isStepUpdateEvent = (eventType: string | undefined): boolean => {
  return Boolean(eventType && STEP_UPDATE_EVENTS.has(eventType));
};

export const parseStepUpdateEvent = (
  eventType: string | undefined,
  obj: Record<string, unknown>,
  ts: string,
): ParsedProgressEvent | null => {
  if (!isStepUpdateEvent(eventType)) return null;

  let summary: string | null = null;

  if (Array.isArray(obj.steps)) {
    summary = summarizeStepsArray(obj.steps);
  }

  if (!summary && obj.step && typeof obj.step === 'object') {
    const stepObj = obj.step as Record<string, unknown>;
    const title = pickFirstString(stepObj, [
      'title',
      'name',
      'label',
      'description',
      'message',
      'text',
    ]);
    const status =
      typeof stepObj.status === 'string' && stepObj.status.trim()
        ? humanizeStatus(stepObj.status)
        : '';
    if (title) {
      summary = status
        ? `${truncateSingleLine(title, 80)} (${status})`
        : truncateSingleLine(title, 90);
    }
  }

  if (!summary && typeof obj.step === 'string' && obj.step.trim()) {
    summary = truncateSingleLine(obj.step, 90);
  }

  if (!summary) {
    const directText = pickFirstString(obj, [
      'title',
      'summary',
      'description',
      'detail',
      'message',
      'text',
    ]);
    const status =
      typeof obj.status === 'string' && obj.status.trim()
        ? humanizeStatus(obj.status)
        : '';
    if (directText) {
      summary = status
        ? `${truncateSingleLine(directText, 80)} (${status})`
        : truncateSingleLine(directText, 90);
    } else if (status) {
      summary = `Progress update: ${status}`;
    } else {
      summary = 'Updated progress';
    }
  }

  return {
    phase: 'running',
    activity: summary,
    step: `[${ts}] 📋 ${summary}`,
    logText: `[${ts}] 📋 ${summary}\n`,
    isStructured: true,
  };
};

export const parseFallbackJsonEvent = (
  eventLabel: string | undefined,
  obj: Record<string, unknown>,
  ts: string,
): ParsedProgressEvent | null => {
  const msg = pickFirstString(obj, [
    'message',
    'text',
    'title',
    'summary',
    'description',
    'detail',
    'status',
  ]);
  const readableEvent = eventLabel ? humanizeIdentifier(eventLabel) : '';

  if (!readableEvent && !msg) return null;

  const label =
    readableEvent && msg
      ? `${readableEvent}: ${truncateSingleLine(msg, 90)}`
      : truncateSingleLine(msg || readableEvent, 90);

  return {
    phase: 'running',
    activity: label,
    step: `[${ts}] • ${label}`,
    logText: `[${ts}] • ${label}\n`,
    isStructured: true,
  };
};
