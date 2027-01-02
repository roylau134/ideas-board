import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { renderToStaticMarkup } from 'react-dom/server';

import {
  BoardProvider,
  useBoard,
  type BoardContextValue,
} from './BoardContext';

describe('BoardContext', () => {
  it('throws when useBoard is called outside BoardProvider', () => {
    function Consumer() {
      useBoard();
      return null;
    }

    assert.throws(
      () => renderToStaticMarkup(<Consumer />),
      /useBoard must be used within a BoardProvider/,
    );
  });

  it('provides default board state, derived counts, repo filter, and mutation actions', () => {
    let captured: BoardContextValue | null = null;

    function Consumer() {
      captured = useBoard();
      return (
        <div>
          {`${captured.state.cards.length}:${captured.runningCount}:${captured.maxConcurrentCards}:${captured.selectedRepoFilter}:${captured.visibleCards.length}`}
        </div>
      );
    }

    const html = renderToStaticMarkup(
      <BoardProvider>
        <Consumer />
      </BoardProvider>,
    );

    assert.equal(html, '<div>0:0:2:all:0</div>');
    assert.ok(captured !== null);
    const ctx: BoardContextValue = captured;
    assert.equal(ctx.connected, false);
    assert.equal(typeof ctx.setSelectedRepoFilter, 'function');
    assert.equal(typeof ctx.moveCard, 'function');
    assert.equal(typeof ctx.applyCardUpdate, 'function');
    assert.equal(typeof ctx.applyConfigUpdate, 'function');
    assert.equal(typeof ctx.applyLocalModelsUpdate, 'function');
    assert.equal(typeof ctx.applySyncStatus, 'function');
    assert.equal(typeof ctx.syncNow, 'function');
    assert.equal(typeof ctx.toggleAutoPickup, 'function');
    assert.equal(typeof ctx.togglePlanApproval, 'function');
    assert.equal(typeof ctx.resolveConflictFromCard, 'function');
    assert.equal(typeof ctx.stopAgent, 'function');
  });
});
