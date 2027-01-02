import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { borders, scrim, surfaces, text, tones } from './tokens.js';

const CSS_VAR_RE = /^var\(--[a-zA-Z0-9_-]+\)$/;

describe('Braid vanilla-extract color tokens', () => {
  it('maps every surface token to a Braid CSS custom property', () => {
    Object.entries(surfaces).forEach(([key, value]) => {
      assert.match(
        value,
        CSS_VAR_RE,
        `surfaces.${key} should resolve to a Braid CSS variable, got: ${value}`,
      );
    });
  });

  it('maps every text token to a Braid CSS custom property', () => {
    Object.entries(text).forEach(([key, value]) => {
      assert.match(
        value,
        CSS_VAR_RE,
        `text.${key} should resolve to a Braid CSS variable, got: ${value}`,
      );
    });
  });

  it('maps every border token to a Braid CSS custom property', () => {
    Object.entries(borders).forEach(([key, value]) => {
      assert.match(
        value,
        CSS_VAR_RE,
        `borders.${key} should resolve to a Braid CSS variable, got: ${value}`,
      );
    });
  });

  it('maps every semantic tone preset to Braid CSS custom properties', () => {
    Object.entries(tones).forEach(([toneName, tone]) => {
      assert.match(tone.background, CSS_VAR_RE, `tones.${toneName}.background`);
      assert.match(tone.border, CSS_VAR_RE, `tones.${toneName}.border`);
      assert.match(tone.color, CSS_VAR_RE, `tones.${toneName}.color`);
    });
  });

  it('keeps distinct critical and positive tone tokens for conflict vs open PR badges', () => {
    assert.notEqual(tones.critical.background, tones.positive.background);
    assert.notEqual(tones.critical.color, tones.positive.color);
    assert.notEqual(tones.critical.border, tones.positive.border);
  });

  it('provides a translucent modal backdrop scrim', () => {
    assert.match(scrim.modalBackdrop, /^rgba\(/);
  });
});
