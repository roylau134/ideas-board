import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppProviders } from './AppProviders.js';
import { useBoardState } from './BoardStateContext.js';
import { useBoardUi } from './BoardUiContext.js';
import { useLocalModelsContext } from './LocalModelsContext.js';

describe('React context hook guards', () => {
  it('throws when useBoardState is called outside BoardStateProvider', () => {
    function Consumer() {
      useBoardState();
      return null;
    }

    assert.throws(
      () => renderToStaticMarkup(createElement(Consumer)),
      /useBoardState must be used within a BoardStateProvider/,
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

  it('throws when useBoardUi is called outside BoardUiProvider', () => {
    function Consumer() {
      useBoardUi();
      return null;
    }

    assert.throws(
      () => renderToStaticMarkup(createElement(Consumer)),
      /useBoardUi must be used within a BoardUiProvider/,
    );
  });

  it('provides all three contexts when wrapped in AppProviders', () => {
    function Consumer() {
      const boardState = useBoardState();
      const localModels = useLocalModelsContext();
      const boardUi = useBoardUi();
      return createElement(
        'div',
        null,
        `${boardState.state.cards.length}:${localModels.scanningModels}:${boardUi.showSettings}`,
      );
    }

    const html = renderToStaticMarkup(
      createElement(AppProviders, null, createElement(Consumer)),
    );
    assert.equal(html, '<div>0:false:false</div>');
  });
});
