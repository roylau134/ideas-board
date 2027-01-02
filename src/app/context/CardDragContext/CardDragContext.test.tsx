import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { renderToStaticMarkup } from 'react-dom/server';

import { BoardProvider } from '../BoardContext/BoardContext';

import {
  CardDragProvider,
  useCardDrag,
  type CardDragContextValue,
} from './CardDragContext';

describe('CardDragContext', () => {
  it('throws when useCardDrag is called outside CardDragProvider', () => {
    function Consumer() {
      useCardDrag();
      return null;
    }

    assert.throws(
      () => renderToStaticMarkup(<Consumer />),
      /useCardDrag must be used within a CardDragProvider/,
    );
  });

  it('throws when CardDragProvider is rendered outside BoardProvider', () => {
    assert.throws(
      () =>
        renderToStaticMarkup(
          <CardDragProvider>
            <div />
          </CardDragProvider>,
        ),
      /useBoard must be used within a BoardProvider/,
    );
  });

  it('provides initial drag state and drag handlers within BoardProvider', () => {
    let captured: CardDragContextValue | null = null;

    function Consumer() {
      captured = useCardDrag();
      return <div>{String(captured.draggedCardId)}</div>;
    }

    const html = renderToStaticMarkup(
      <BoardProvider>
        <CardDragProvider>
          <Consumer />
        </CardDragProvider>
      </BoardProvider>,
    );

    assert.equal(html, '<div>null</div>');
    assert.ok(captured !== null);
    const ctx: CardDragContextValue = captured;
    assert.equal(ctx.draggedCardId, null);
    assert.equal(typeof ctx.startDragCard, 'function');
    assert.equal(typeof ctx.dropCardOnColumn, 'function');
    assert.equal(typeof ctx.clearDragCard, 'function');
  });
});
