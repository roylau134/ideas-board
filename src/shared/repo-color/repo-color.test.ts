import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  getRepoColorTheme,
  hashRepoId,
  normalizeRepoColor,
  REPO_COLOR_PALETTE,
  resolveRepoColorMap,
} from './repo-color.js';

describe('shared/repo-color', () => {
  it('exposes 8 distinct curated presets with valid hex values', () => {
    assert.equal(REPO_COLOR_PALETTE.length, 8);
    const ids = new Set(REPO_COLOR_PALETTE.map((p) => p.id));
    assert.equal(ids.size, 8);
    for (const preset of REPO_COLOR_PALETTE) {
      assert.match(preset.accent, /^#[0-9a-f]{6}$/);
      assert.match(preset.background, /^#[0-9a-f]{6}$/);
      assert.match(preset.border, /^#[0-9a-f]{6}$/);
      assert.match(preset.text, /^#[0-9a-f]{6}$/);
    }
  });

  it('normalizes valid preset IDs and 6-digit hex colors, rejecting invalid values', () => {
    assert.equal(normalizeRepoColor('emerald'), 'emerald');
    assert.equal(normalizeRepoColor('  BLUE  '), 'blue');
    assert.equal(normalizeRepoColor('#FF00AA'), '#ff00aa');
    assert.equal(normalizeRepoColor(' #123456 '), '#123456');

    assert.equal(normalizeRepoColor(''), undefined);
    assert.equal(normalizeRepoColor('   '), undefined);
    assert.equal(normalizeRepoColor('#fff'), undefined);
    assert.equal(normalizeRepoColor('rgb(1,2,3)'), undefined);
    assert.equal(normalizeRepoColor('not-a-color'), undefined);
    assert.equal(normalizeRepoColor(undefined), undefined);
    assert.equal(normalizeRepoColor(123), undefined);
  });

  it('deterministically assigns distinct colors to repos even when hashes collide', () => {
    // Find two distinct repo IDs that hash to the same palette slot.
    const slotA = hashRepoId('repo-alpha') % REPO_COLOR_PALETTE.length;
    let collidingId = '';
    for (let i = 0; i < 200; i += 1) {
      const candidate = `repo-candidate-${i}`;
      if (hashRepoId(candidate) % REPO_COLOR_PALETTE.length === slotA) {
        collidingId = candidate;
        break;
      }
    }
    assert.ok(collidingId, 'expected to find a colliding repo ID');

    const map = resolveRepoColorMap([
      { id: 'repo-alpha' },
      { id: collidingId },
    ]);
    const themeA = map.get('repo-alpha');
    const themeB = map.get(collidingId);
    assert.ok(themeA && themeB);
    assert.notEqual(themeA.id, themeB.id);

    // Deterministic across repeated calls
    const mapAgain = resolveRepoColorMap([
      { id: 'repo-alpha' },
      { id: collidingId },
    ]);
    assert.equal(mapAgain.get('repo-alpha')?.id, themeA.id);
    assert.equal(mapAgain.get(collidingId)?.id, themeB.id);
  });

  it('reserves explicit preset overrides before assigning auto colors', () => {
    const autoSlot = hashRepoId('repo-auto') % REPO_COLOR_PALETTE.length;
    const desiredPreset = REPO_COLOR_PALETTE[autoSlot].id;

    const map = resolveRepoColorMap([
      { id: 'repo-auto' },
      { id: 'repo-explicit', color: desiredPreset },
    ]);

    assert.equal(map.get('repo-explicit')?.id, desiredPreset);
    assert.notEqual(map.get('repo-auto')?.id, desiredPreset);
  });

  it('wraps cleanly when more than 8 auto-colored repos exist', () => {
    const repos = Array.from({ length: 10 }, (_, i) => ({ id: `repo-${i}` }));
    const map = resolveRepoColorMap(repos);
    assert.equal(map.size, 10);
    const firstEightIds = new Set(
      repos.slice(0, 8).map((r) => map.get(r.id)?.id),
    );
    assert.equal(firstEightIds.size, 8);
  });

  it('derives readable themes for custom hex overrides including very light colors', () => {
    const lightTheme = getRepoColorTheme('#fef08a', 'repo-1');
    assert.equal(lightTheme.isCustom, true);
    assert.equal(lightTheme.accent, '#fef08a');
    assert.match(lightTheme.background, /^#[0-9a-f]{6}$/);
    assert.match(lightTheme.border, /^#[0-9a-f]{6}$/);
    assert.match(lightTheme.text, /^#[0-9a-f]{6}$/);
    assert.notEqual(lightTheme.text, '#fef08a');

    const darkTheme = getRepoColorTheme('#1e293b', 'repo-2');
    assert.equal(darkTheme.isCustom, true);
    assert.equal(darkTheme.accent, '#1e293b');
    assert.equal(darkTheme.text, '#1e293b');
  });
});
