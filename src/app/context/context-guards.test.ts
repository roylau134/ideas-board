import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BoardProvider, useBoard } from './BoardContext.js';
import { CardDragProvider, useCardDrag } from './CardDragContext.js';
import {
  LocalModelsProvider,
  useLocalModelsContext,
} from './LocalModelsContext.js';
import { ModalProvider, useModals } from './ModalContext.js';

describe('React context hook guards', () => {
  it('throws when useBoard is called outside BoardProvider', () => {
    function Consumer() {
      useBoard();
      return null;
    }

    assert.throws(
      () => renderToStaticMarkup(createElement(Consumer)),
      /useBoard must be used within a BoardProvider/,
    );
  });

  it('throws when useLocalModelsContext is called outside LocalModelsProvider', () => {
    function Consumer() {
      useLocalModelsContext();
      return null;
    }

    assert.throws(
      () => renderToStaticMarkup(createElement(Consumer)),
      /useLocalModelsContext must be used within a LocalModelsProvider/,
    );
  });

  it('throws when useModals is called outside ModalProvider', () => {
    function Consumer() {
      useModals();
      return null;
    }

    assert.throws(
      () => renderToStaticMarkup(createElement(Consumer)),
      /useModals must be used within a ModalProvider/,
    );
  });

  it('throws when useCardDrag is called outside CardDragProvider', () => {
    function Consumer() {
      useCardDrag();
      return null;
    }

    assert.throws(
      () => renderToStaticMarkup(createElement(Consumer)),
      /useCardDrag must be used within a CardDragProvider/,
    );
  });

  it('provides all four contexts when nested directly', () => {
    function Consumer() {
      const board = useBoard();
      const localModels = useLocalModelsContext();
      const modals = useModals();
      const drag = useCardDrag();
      return createElement(
        'div',
        null,
        `${board.state.cards.length}:${localModels.scanningModels}:${modals.showSettings}:${drag.draggedCardId}`,
      );
    }

    const html = renderToStaticMarkup(
      createElement(
        BoardProvider,
        null,
        createElement(
          LocalModelsProvider,
          null,
          createElement(
            ModalProvider,
            null,
            createElement(CardDragProvider, null, createElement(Consumer)),
          ),
        ),
      ),
    );
    assert.equal(html, '<div>0:false:false:null</div>');
  });
});
