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
    const Consumer = () => {
      useModals();
      return null;
    };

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
            <></>
          </ModalProvider>,
        ),
      /useBoard must be used within a BoardProvider/,
    );
  });

  it('provides initial modal state and callbacks within BoardProvider', () => {
    let captured: ModalContextValue | null = null;

    const Consumer = () => {
      captured = useModals();
      return (
        <>
          {`${String(captured.selectedCardRef)}:${captured.showSettings}:${captured.showNewCard}`}
        </>
      );
    };

    const html = renderToStaticMarkup(
      <BoardProvider>
        <ModalProvider>
          <Consumer />
        </ModalProvider>
      </BoardProvider>,
    );

    assert.equal(html, 'null:false:false');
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

      const Consumer = () => {
        capturedRef = useModals().selectedCardRef;
        return <>{String(capturedRef)}</>;
      };

      const html = renderToStaticMarkup(
        <BoardProvider>
          <ModalProvider>
            <Consumer />
          </ModalProvider>
        </BoardProvider>,
      );

      assert.equal(html, 'IDEA-69');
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
