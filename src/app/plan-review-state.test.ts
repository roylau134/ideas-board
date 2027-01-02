import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { computePlanReviewDisplayState } from './plan-review-state.js';

describe('computePlanReviewDisplayState', () => {
  it('returns active Plan First state and guidance when requirePlanApproval is true', () => {
    const state = computePlanReviewDisplayState(true);
    assert.equal(state.enabled, true);
    assert.equal(state.headerButtonLabel, 'Plan First');
    assert.match(state.headerButtonTitle, /Plan-first is ON/i);
    assert.match(state.emptyHint, /TODO cards will draft a plan here/i);
  });

  it('returns Manual state and guidance when requirePlanApproval is false', () => {
    const state = computePlanReviewDisplayState(false);
    assert.equal(state.enabled, false);
    assert.equal(state.headerButtonLabel, 'Manual');
    assert.match(state.headerButtonTitle, /Plan-first is OFF/i);
    assert.match(state.emptyHint, /Toggle Plan First above/i);
  });
});
