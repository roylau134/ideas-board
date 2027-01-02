import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  parseAgyModelsOutput,
  parseGenericModelsOutput,
  parseLlmModelsOutput,
  parseOllamaListOutput,
  scanLocalModels,
  type ModelCommandRunner,
} from './models.js';

describe('local model output parsers', () => {
  it('parses tab-separated, multi-space, and spinner-prefixed agy models output', () => {
    const raw = [
      '\r⠋ Fetching available models...\r⠙ Fetching available models...\rgemini-4-neon-high\tGemini Neon (High)',
      '\x1b[32mgemini-4-neon-xhigh\x1b[0m            Gemini Neon (XHigh)',
      'claude-sonnet-5-5-high\tClaude Sonnet 5.5 (High)',
      'gemini-4-neon-high\tDuplicate Should Be Ignored',
      'Fetching available models...',
      '---',
      'plain-model-id',
      '',
    ].join('\n');

    assert.deepEqual(parseAgyModelsOutput(raw), [
      { id: 'gemini-4-neon-high', label: 'Gemini Neon (High)', source: 'agy' },
      {
        id: 'gemini-4-neon-xhigh',
        label: 'Gemini Neon (XHigh)',
        source: 'agy',
      },
      {
        id: 'claude-sonnet-5-5-high',
        label: 'Claude Sonnet 5.5 (High)',
        source: 'agy',
      },
      { id: 'plain-model-id', label: 'plain-model-id', source: 'agy' },
    ]);
  });

  it('parses ollama list output and skips the header row', () => {
    const raw = [
      'NAME                        ID              SIZE      MODIFIED',
      'llama3.2:latest             a80c4f17acd5    2.0 GB    2 weeks ago',
      'qwen2.5-coder:7b            b21d9f3a81e2    4.7 GB    3 days ago',
      'llama3.2:latest             a80c4f17acd5    2.0 GB    2 weeks ago',
    ].join('\n');

    assert.deepEqual(parseOllamaListOutput(raw), [
      { id: 'llama3.2:latest', label: 'llama3.2:latest', source: 'ollama' },
      { id: 'qwen2.5-coder:7b', label: 'qwen2.5-coder:7b', source: 'ollama' },
    ]);
  });

  it('parses llm models output with provider prefixes and aliases', () => {
    const raw = [
      'OpenAI Chat: gpt-4o (aliases: 4o)',
      '  Supports tools',
      'Anthropic Messages: claude-sonnet-4-5',
      'Default: gpt-4o',
    ].join('\n');

    assert.deepEqual(parseLlmModelsOutput(raw), [
      { id: 'gpt-4o', label: 'gpt-4o (OpenAI Chat)', source: 'llm' },
      {
        id: 'claude-sonnet-4-5',
        label: 'claude-sonnet-4-5 (Anthropic Messages)',
        source: 'llm',
      },
    ]);
  });

  it('parses generic model lists cleanly', () => {
    const raw = [
      'MODEL\tDESCRIPTION',
      'openai/gpt-4.1\tGPT 4.1',
      'anthropic/claude-opus',
    ].join('\n');
    assert.deepEqual(parseGenericModelsOutput(raw, 'opencode'), [
      { id: 'openai/gpt-4.1', label: 'GPT 4.1', source: 'opencode' },
      {
        id: 'anthropic/claude-opus',
        label: 'anthropic/claude-opus',
        source: 'opencode',
      },
    ]);
  });
});

describe('scanLocalModels', () => {
  const fixedNow = new Date('2026-12-30T09:00:00.000Z');

  it('runs exact configured agy binary with `models` subcommand', async () => {
    const calls: Array<{ cmd: string; args: string[] }> = [];
    const runner: ModelCommandRunner = async (cmd, args) => {
      calls.push({ cmd, args });
      return {
        stdout:
          'gemini-4-neon-high\tGemini Neon (High)\nclaude-opus-5-5-high\tClaude Opus 5.5 (High)\n',
        stderr: 'Fetching available models...\n',
        exitCode: 0,
      };
    };

    const result = await scanLocalModels({
      agentCommand:
        '/Users/roy/.local/bin/agy --dangerously-skip-permissions -p',
      runner,
      now: fixedNow,
    });

    assert.deepEqual(calls, [
      { cmd: '/Users/roy/.local/bin/agy', args: ['models'] },
    ]);
    assert.equal(result.source, 'agy');
    assert.equal(result.command, '/Users/roy/.local/bin/agy models');
    assert.equal(result.scannedAt, fixedNow.toISOString());
    assert.equal(result.error, undefined);
    assert.deepEqual(result.models, [
      { id: 'gemini-4-neon-high', label: 'Gemini Neon (High)', source: 'agy' },
      {
        id: 'claude-opus-5-5-high',
        label: 'Claude Opus 5.5 (High)',
        source: 'agy',
      },
    ]);
  });

  it('runs ollama list when agentCommand uses ollama', async () => {
    const calls: Array<{ cmd: string; args: string[] }> = [];
    const runner: ModelCommandRunner = async (cmd, args) => {
      calls.push({ cmd, args });
      return {
        stdout: 'NAME ID SIZE MODIFIED\nqwen2.5-coder:14b abc 9GB today\n',
        stderr: '',
        exitCode: 0,
      };
    };

    const result = await scanLocalModels({
      agentCommand: 'ollama run',
      runner,
      now: fixedNow,
    });

    assert.deepEqual(calls, [{ cmd: 'ollama', args: ['list'] }]);
    assert.equal(result.source, 'ollama');
    assert.deepEqual(result.models, [
      { id: 'qwen2.5-coder:14b', label: 'qwen2.5-coder:14b', source: 'ollama' },
    ]);
  });

  it('returns clear error when configured CLI is missing or exits non-zero', async () => {
    const missingRunner: ModelCommandRunner = async () => ({
      stdout: '',
      stderr: '',
      exitCode: null,
      errorCode: 'ENOENT',
      errorMessage: 'spawn /missing/agy ENOENT',
    });

    const missing = await scanLocalModels({
      agentCommand: '/missing/agy -p',
      runner: missingRunner,
      now: fixedNow,
    });
    assert.deepEqual(missing.models, []);
    assert.match(missing.error ?? '', /not found on this machine/i);

    const failingRunner: ModelCommandRunner = async () => ({
      stdout: '',
      stderr: 'Error: not signed in\n',
      exitCode: 1,
    });

    const failing = await scanLocalModels({
      agentCommand: 'agy -p',
      runner: failingRunner,
      now: fixedNow,
    });
    assert.deepEqual(failing.models, []);
    assert.match(failing.error ?? '', /not signed in/i);
  });

  it('auto-probes local CLIs when agentCommand is generic or empty', async () => {
    const runner: ModelCommandRunner = async (cmd) => {
      if (cmd === 'agy') {
        return {
          stdout: 'gemini-4-neon-high\tGemini Neon (High)\n',
          stderr: '',
          exitCode: 0,
        };
      }
      if (cmd === 'ollama') {
        return {
          stdout: 'NAME ID SIZE MODIFIED\nllama3.2:latest abc 2GB today\n',
          stderr: '',
          exitCode: 0,
        };
      }
      return { stdout: '', stderr: '', exitCode: null, errorCode: 'ENOENT' };
    };

    const result = await scanLocalModels({
      agentCommand: 'node custom-agent.mjs',
      runner,
      now: fixedNow,
    });

    assert.equal(result.source, 'agy, ollama');
    assert.equal(result.command, 'agy models, ollama list');
    assert.equal(result.error, undefined);
    assert.deepEqual(result.models, [
      { id: 'gemini-4-neon-high', label: 'Gemini Neon (High)', source: 'agy' },
      { id: 'llama3.2:latest', label: 'llama3.2:latest', source: 'ollama' },
    ]);
  });

  it('reports a clean error when no supported local CLIs are installed', async () => {
    const runner: ModelCommandRunner = async () => ({
      stdout: '',
      stderr: '',
      exitCode: null,
      errorCode: 'ENOENT',
    });

    const result = await scanLocalModels({
      agentCommand: '',
      runner,
      now: fixedNow,
    });

    assert.deepEqual(result.models, []);
    assert.match(result.error ?? '', /No supported local LLM CLI found/i);
  });
});
