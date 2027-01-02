import path from 'node:path';

import type { LlmModelOption } from '../../shared/types.js';

// eslint-disable-next-line no-control-regex
const ANSI_REGEX = /\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g;
const NOISE_LINE_REGEX =
  /^(fetching|loading|scanning|listing|usage:|error:|flags:|available\b)/i;
const SEPARATOR_LINE_REGEX = /^[-=_─━\s]+$/;
const MODEL_ID_REGEX = /^[a-z0-9][a-z0-9._:/@-]*$/i;

export function stripAnsiAndControl(raw: string): string {
  return raw.replace(ANSI_REGEX, '');
}

function normalizeOutputLines(stdout: string): string[] {
  const cleaned = stripAnsiAndControl(stdout).replace(/\r\n/g, '\n');
  const lines: string[] = [];
  for (const rawLine of cleaned.split('\n')) {
    const segments = rawLine.split('\r');
    const lastNonEmpty =
      [...segments].reverse().find((seg) => seg.trim().length > 0) ?? '';
    const trimmed = lastNonEmpty.trim();
    if (!trimmed) continue;
    if (SEPARATOR_LINE_REGEX.test(trimmed)) continue;
    lines.push(trimmed);
  }
  return lines;
}

function deduplicateModels(models: LlmModelOption[]): LlmModelOption[] {
  const seen = new Set<string>();
  const result: LlmModelOption[] = [];
  for (const model of models) {
    const id = model.id.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    result.push({
      id,
      label: model.label.trim() || id,
      ...(model.source ? { source: model.source } : {}),
    });
  }
  return result;
}

export function resolveCommandBinary(agentCommand: string): {
  cmd: string;
  bin: string;
} {
  const parts = agentCommand.trim().split(/\s+/).filter(Boolean);
  const cmd = parts[0] ?? '';
  const bin = cmd
    ? path
        .basename(cmd)
        .replace(/\.(exe|cmd|bat)$/i, '')
        .toLowerCase()
    : '';
  return { cmd, bin };
}

export function parseAgyModelsOutput(stdout: string): LlmModelOption[] {
  const parsed: LlmModelOption[] = [];

  for (const line of normalizeOutputLines(stdout)) {
    if (NOISE_LINE_REGEX.test(line)) continue;
    if (/^(model|id|name)\s+(label|name|description)/i.test(line)) continue;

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

    if (!id || !MODEL_ID_REGEX.test(id)) continue;
    parsed.push({ id, label, source: 'agy' });
  }

  return deduplicateModels(parsed);
}

export function parseOllamaListOutput(stdout: string): LlmModelOption[] {
  const parsed: LlmModelOption[] = [];

  for (const line of normalizeOutputLines(stdout)) {
    if (NOISE_LINE_REGEX.test(line)) continue;
    if (/^NAME\s+ID\b/i.test(line)) continue;

    const firstToken = line.split(/\s+/)[0] ?? '';
    if (!firstToken || !MODEL_ID_REGEX.test(firstToken)) continue;
    parsed.push({ id: firstToken, label: firstToken, source: 'ollama' });
  }

  return deduplicateModels(parsed);
}

export function parseLlmModelsOutput(stdout: string): LlmModelOption[] {
  const parsed: LlmModelOption[] = [];

  for (const rawLine of stripAnsiAndControl(stdout)
    .replace(/\r\n/g, '\n')
    .split('\n')) {
    if (!rawLine.trim() || /^\s/.test(rawLine)) continue;
    const line = rawLine.trim();
    if (NOISE_LINE_REGEX.test(line) || /^default:/i.test(line)) continue;

    const colonIdx = line.indexOf(':');
    if (colonIdx <= 0) continue;

    const provider = line.slice(0, colonIdx).trim();
    const rest = line.slice(colonIdx + 1).trim();
    const withoutAliases = rest.replace(/\s*\(aliases:.*\)\s*$/i, '').trim();
    const id = withoutAliases.split(/\s+/)[0] ?? '';
    if (!id || !MODEL_ID_REGEX.test(id)) continue;

    const label = provider ? `${id} (${provider})` : id;
    parsed.push({ id, label, source: 'llm' });
  }

  return deduplicateModels(parsed);
}

export function parseGenericModelsOutput(
  stdout: string,
  source: string,
): LlmModelOption[] {
  const parsed: LlmModelOption[] = [];

  for (const line of normalizeOutputLines(stdout)) {
    if (NOISE_LINE_REGEX.test(line)) continue;
    if (/^(model|id|name)\b/i.test(line) && /\s/.test(line)) continue;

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

    if (!id || !MODEL_ID_REGEX.test(id)) continue;
    parsed.push({ id, label, source });
  }

  return deduplicateModels(parsed);
}
