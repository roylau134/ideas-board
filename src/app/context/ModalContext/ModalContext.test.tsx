import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { renderToStaticMarkup } from 'react-dom/server';

import { BoardProvider } from '../BoardContext/BoardContext';

import {
  ModalProvider,
  useModals,
  type ModalContextValue,
} from './ModalContext';

describe('ModalContext', () => {
  it('throws when useModals is called outside ModalProvider', () => {
    function Consumer() {
      useModals();
      return null;
    }

    assert.throws(
      () => renderToStaticMarkup(<Consumer />),
      /useModals must be used within a ModalProvider/,
    );
  });

  it('throws when ModalProvider is rendered outside BoardProvider', () => {
    assert.throws(
      () =>
        renderToStaticMarkup(
          <ModalProvider>
            <div />
          </ModalProvider>,
        ),
      /useBoard must be used within a BoardProvider/,
    );
  });

  it('provides initial modal state and callbacks within BoardProvider', () => {
    let captured: ModalContextValue | null = null;

    function Consumer() {
      captured = useModals();
      return (
        <div>
          {`${String(captured.selectedCardRef)}:${captured.showSettings}:${captured.showNewCard}`}
        </div>
      );
    }

    const html = renderToStaticMarkup(
      <BoardProvider>
        <ModalProvider>
          <Consumer />
        </ModalProvider>
      </BoardProvider>,
    );

    assert.equal(html, '<div>null:false:false</div>');
    assert.ok(captured !== null);
    const ctx: ModalContextValue = captured;
    assert.equal(ctx.selectedCardRef, null);
    assert.equal(ctx.selectedCard, null);
    assert.equal(ctx.showSettings, false);
    assert.equal(ctx.showNewCard, false);
    assert.equal(typeof ctx.selectCard, 'function');
    assert.equal(typeof ctx.closeCard, 'function');
    assert.equal(typeof ctx.openSettings, 'function');
    assert.equal(typeof ctx.closeSettings, 'function');
    assert.equal(typeof ctx.openNewCard, 'function');
    assert.equal(typeof ctx.closeNewCard, 'function');
  });

  it('initializes selectedCardRef from window.location query parameter', () => {
    const prevWindow = globalThis.window;
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: {
        location: { pathname: '/', search: '?card=IDEA-69' },
      },
    });

    try {
      let capturedRef: string | null = null;

      function Consumer() {
        capturedRef = useModals().selectedCardRef;
        return <div>{String(capturedRef)}</div>;
      }

      const html = renderToStaticMarkup(
        <BoardProvider>
          <ModalProvider>
            <Consumer />
          </ModalProvider>
        </BoardProvider>,
      );

      assert.equal(html, '<div>IDEA-69</div>');
      assert.equal(capturedRef, 'IDEA-69');
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        Object.defineProperty(globalThis, 'window', {
          configurable: true,
          writable: true,
          value: prevWindow,
        });
      }
    }
  });
});
