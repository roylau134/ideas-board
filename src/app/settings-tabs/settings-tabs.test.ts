import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  DEFAULT_SETTINGS_TAB,
  getInitialExpandedRepoIds,
  getRepositoriesTabLabel,
  isRepoExpanded,
  reconcileExpandedRepoIds,
  SETTINGS_TABS,
  toggleRepoExpanded,
} from './settings-tabs.js';

describe('settings-tabs helpers', () => {
  it('defines the three settings tabs with repositories as default', () => {
    assert.equal(DEFAULT_SETTINGS_TAB, 'repositories');
    assert.deepEqual(
      SETTINGS_TABS.map((t) => t.id),
      ['repositories', 'agent', 'workflow'],
    );
    assert.equal(getRepositoriesTabLabel(2), 'Repositories (2)');
    assert.equal(getRepositoriesTabLabel(0), 'Repositories (0)');
    assert.equal(getRepositoriesTabLabel(-3), 'Repositories (0)');
  });

  it('expands the single repo or only the default repo initially', () => {
    assert.deepEqual(getInitialExpandedRepoIds([], 'r1'), []);
    assert.deepEqual(getInitialExpandedRepoIds([{ id: 'r1' }], 'r1'), ['r1']);
    assert.deepEqual(
      getInitialExpandedRepoIds([{ id: 'r1' }, { id: 'r2' }], 'r2'),
      ['r2'],
    );
    assert.deepEqual(
      getInitialExpandedRepoIds([{ id: 'r1' }, { id: 'r2' }], 'missing'),
      ['r1'],
    );
  });

  it('always treats a single repository as expanded and respects state for multiple', () => {
    assert.equal(isRepoExpanded('r1', [], 1), true);
    assert.equal(isRepoExpanded('r1', ['r1'], 2), true);
    assert.equal(isRepoExpanded('r2', ['r1'], 2), false);
  });

  it('toggles repository expanded state immutably', () => {
    assert.deepEqual(toggleRepoExpanded(['r1'], 'r2'), ['r1', 'r2']);
    assert.deepEqual(toggleRepoExpanded(['r1', 'r2'], 'r1'), ['r2']);
  });

  it('reconciles expanded IDs when repos are added or removed', () => {
    assert.deepEqual(
      reconcileExpandedRepoIds(['r1'], [{ id: 'r1' }, { id: 'r2' }], 'r2'),
      ['r1', 'r2'],
    );
    assert.deepEqual(
      reconcileExpandedRepoIds(['r1', 'r2'], [{ id: 'r1' }, { id: 'r3' }]),
      ['r1'],
    );
    assert.deepEqual(reconcileExpandedRepoIds([], [{ id: 'r2' }]), ['r2']);
    assert.deepEqual(reconcileExpandedRepoIds(['r1'], []), []);
  });
});
