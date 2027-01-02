import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  buildModelSelectOptions,
  formatModelScanStatus,
} from './model-state.js';

describe('buildModelSelectOptions', () => {
  it('returns scanned models in order without duplicating selected model', () => {
    const options = buildModelSelectOptions(
      {
        models: [
          {
            id: 'gemini-4-neon-high',
            label: 'Gemini Neon (High)',
            source: 'agy',
          },
          {
            id: 'claude-sonnet-5-5-high',
            label: 'Claude Sonnet 5.5 (High)',
            source: 'agy',
          },
        ],
        scannedAt: '2026-12-30T09:00:00.000Z',
      },
      'gemini-4-neon-high',
    );

    assert.deepEqual(options, [
      { id: 'gemini-4-neon-high', label: 'Gemini Neon (High)', source: 'agy' },
      {
        id: 'claude-sonnet-5-5-high',
        label: 'Claude Sonnet 5.5 (High)',
        source: 'agy',
      },
    ]);
  });

  it('prepends a configured fallback option when selected model is not in scanned models', () => {
    const options = buildModelSelectOptions(
      {
        models: [
          {
            id: 'gemini-4-neon-high',
            label: 'Gemini Neon (High)',
            source: 'agy',
          },
        ],
        scannedAt: '2026-12-30T09:00:00.000Z',
      },
      'custom-model-v1',
    );

    assert.deepEqual(options, [
      {
        id: 'custom-model-v1',
        label: 'custom-model-v1 (configured)',
        isConfiguredFallback: true,
      },
      { id: 'gemini-4-neon-high', label: 'Gemini Neon (High)', source: 'agy' },
    ]);
  });
});

describe('formatModelScanStatus', () => {
  it('handles scanning, errors, idle, empty warning, singular, and plural counts', () => {
    assert.deepEqual(formatModelScanStatus(undefined, true), {
      tone: 'scanning',
      text: 'Scanning local machine for available models...',
    });

    assert.deepEqual(
      formatModelScanStatus(undefined, false, 'Network failed'),
      {
        tone: 'error',
        text: 'Network failed',
      },
    );

    assert.deepEqual(
      formatModelScanStatus(
        {
          models: [],
          scannedAt: '2026-12-30T09:00:00.000Z',
          error: 'agy not found',
        },
        false,
      ),
      { tone: 'error', text: 'agy not found' },
    );

    assert.equal(formatModelScanStatus(undefined, false).tone, 'idle');

    assert.deepEqual(
      formatModelScanStatus(
        {
          models: [],
          scannedAt: '2026-12-30T09:00:00.000Z',
          command: 'agy models',
        },
        false,
      ),
      { tone: 'warning', text: 'No local models detected via agy models.' },
    );

    assert.deepEqual(
      formatModelScanStatus(
        {
          models: [{ id: 'm1', label: 'Model 1' }],
          scannedAt: '2026-12-30T09:00:00.000Z',
          command: 'agy models',
        },
        false,
      ),
      { tone: 'success', text: 'Found 1 local model via agy models.' },
    );

    assert.deepEqual(
      formatModelScanStatus(
        {
          models: [
            { id: 'm1', label: 'Model 1' },
            { id: 'm2', label: 'Model 2' },
          ],
          scannedAt: '2026-12-30T09:00:00.000Z',
          command: 'agy models',
        },
        false,
      ),
      { tone: 'success', text: 'Found 2 local models via agy models.' },
    );
  });
});
