import path from 'node:path';

import type { LlmModelOption } from '../../shared/types.js';

// eslint-disable-next-line no-control-regex
const ANSI_REGEX = /\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g;
const NOISE_LINE_REGEX =
  /^(fetching|loading|scanning|listing|usage:|error:|flags:|available\b)/i;
const SEPARATOR_LINE_REGEX = /^[-=_─━\s]+$/;
const MODEL_ID_REGEX = /^[a-z0-9][a-z0-9._:/@-]*$/i;

export const stripAnsiAndControl = (raw: string): string => {
  return raw.replace(ANSI_REGEX, '');
};

const normalizeOutputLines = (stdout: string): string[] => {
  const cleaned = stripAnsiAndControl(stdout).replace(/\r\n/g, '\n');
  const lines: string[] = [];
  cleaned.split('\n').forEach((rawLine) => {
    const segments = rawLine.split('\r');
    const lastNonEmpty =
      [...segments].reverse().find((seg) => seg.trim().length > 0) ?? '';
    const trimmed = lastNonEmpty.trim();
    if (!trimmed) return;
    if (SEPARATOR_LINE_REGEX.test(trimmed)) return;
    lines.push(trimmed);
  });
  return lines;
};

const deduplicateModels = (models: LlmModelOption[]): LlmModelOption[] => {
  const seen = new Set<string>();
  const result: LlmModelOption[] = [];
  models.forEach((model) => {
    const id = model.id.trim();
    if (!id || seen.has(id)) return;
    seen.add(id);
    result.push({
      id,
      label: model.label.trim() || id,
      ...(model.source ? { source: model.source } : {}),
    });
  });
  return result;
};

export const resolveCommandBinary = (
  agentCommand: string,
): {
  cmd: string;
  bin: string;
} => {
  const parts = agentCommand.trim().split(/\s+/).filter(Boolean);
  const cmd = parts[0] ?? '';
  const bin = cmd
    ? path
        .basename(cmd)
        .replace(/\.(exe|cmd|bat)$/i, '')
        .toLowerCase()
    : '';
  return { cmd, bin };
};

export const parseAgyModelsOutput = (stdout: string): LlmModelOption[] => {
  const parsed: LlmModelOption[] = [];

  normalizeOutputLines(stdout).forEach((line) => {
    if (NOISE_LINE_REGEX.test(line)) return;
    if (/^(model|id|name)\s+(label|name|description)/i.test(line)) return;

    let id = '';
    let label = '';

    if (line.includes('\t')) {
      const cols = line
        .split(/\t+/)
        .map((col) => col.trim())
        .filter(Boolean);
      id = cols[0] ?? '';
      label = cols.slice(1).join(' ').trim() || id;
    } else if (/\s{2,}/.test(line)) {
      const cols = line
        .split(/\s{2,}/)
        .map((col) => col.trim())
        .filter(Boolean);
      id = cols[0] ?? '';
      label = cols.slice(1).join(' ').trim() || id;
    } else if (!/\s/.test(line)) {
      id = line;
      label = line;
    }

    if (!id || !MODEL_ID_REGEX.test(id)) return;
    parsed.push({ id, label, source: 'agy' });
  });

  return deduplicateModels(parsed);
};

export const parseOllamaListOutput = (stdout: string): LlmModelOption[] => {
  const parsed: LlmModelOption[] = [];

  normalizeOutputLines(stdout).forEach((line) => {
    if (NOISE_LINE_REGEX.test(line)) return;
    if (/^NAME\s+ID\b/i.test(line)) return;

    const firstToken = line.split(/\s+/)[0] ?? '';
    if (!firstToken || !MODEL_ID_REGEX.test(firstToken)) return;
    parsed.push({ id: firstToken, label: firstToken, source: 'ollama' });
  });

  return deduplicateModels(parsed);
};

export const parseLlmModelsOutput = (stdout: string): LlmModelOption[] => {
  const parsed: LlmModelOption[] = [];

  stripAnsiAndControl(stdout)
    .replace(/\r\n/g, '\n')
    .split('\n')
    .forEach((rawLine) => {
      if (!rawLine.trim() || /^\s/.test(rawLine)) return;
      const line = rawLine.trim();
      if (NOISE_LINE_REGEX.test(line) || /^default:/i.test(line)) return;

      const colonIdx = line.indexOf(':');
      if (colonIdx <= 0) return;

      const provider = line.slice(0, colonIdx).trim();
      const rest = line.slice(colonIdx + 1).trim();
      const withoutAliases = rest.replace(/\s*\(aliases:.*\)\s*$/i, '').trim();
      const id = withoutAliases.split(/\s+/)[0] ?? '';
      if (!id || !MODEL_ID_REGEX.test(id)) return;

      const label = provider ? `${id} (${provider})` : id;
      parsed.push({ id, label, source: 'llm' });
    });

  return deduplicateModels(parsed);
};

export const parseGenericModelsOutput = (
  stdout: string,
  source: string,
): LlmModelOption[] => {
  const parsed: LlmModelOption[] = [];

  normalizeOutputLines(stdout).forEach((line) => {
    if (NOISE_LINE_REGEX.test(line)) return;
    if (/^(model|id|name)\b/i.test(line) && /\s/.test(line)) return;

    let id = '';
    let label = '';
    if (line.includes('\t')) {
      const cols = line
        .split(/\t+/)
        .map((col) => col.trim())
        .filter(Boolean);
      id = cols[0] ?? '';
      label = cols.slice(1).join(' ').trim() || id;
    } else if (/\s{2,}/.test(line)) {
      const cols = line
        .split(/\s{2,}/)
        .map((col) => col.trim())
        .filter(Boolean);
      id = cols[0] ?? '';
      label = cols.slice(1).join(' ').trim() || id;
    } else if (!/\s/.test(line)) {
      id = line;
      label = line;
    }

    if (!id || !MODEL_ID_REGEX.test(id)) return;
    parsed.push({ id, label, source });
  });

  return deduplicateModels(parsed);
};
