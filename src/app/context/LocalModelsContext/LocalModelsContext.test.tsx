import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { renderToStaticMarkup } from 'react-dom/server';

import { BoardProvider } from '../BoardContext/BoardContext';

import {
  LocalModelsProvider,
  useLocalModelsContext,
  type LocalModelsContextValue,
} from './LocalModelsContext';

describe('LocalModelsContext', () => {
  it('throws when useLocalModelsContext is called outside LocalModelsProvider', () => {
    function Consumer() {
      useLocalModelsContext();
      return null;
    }

    assert.throws(
      () => renderToStaticMarkup(<Consumer />),
      /useLocalModelsContext must be used within a LocalModelsProvider/,
    );
  });

  it('throws when LocalModelsProvider is rendered outside BoardProvider', () => {
    assert.throws(
      () =>
        renderToStaticMarkup(
          <LocalModelsProvider>
            <div />
          </LocalModelsProvider>,
        ),
      /useBoard must be used within a BoardProvider/,
    );
  });

  it('provides initial local models state and actions within BoardProvider', () => {
    let captured: LocalModelsContextValue | null = null;

    function Consumer() {
      captured = useLocalModelsContext();
      return (
        <div>
          {`${captured.scanningModels}:${captured.updatingModel}:${String(captured.modelActionError)}`}
        </div>
      );
    }

    const html = renderToStaticMarkup(
      <BoardProvider>
        <LocalModelsProvider>
          <Consumer />
        </LocalModelsProvider>
      </BoardProvider>,
    );

    assert.equal(html, '<div>false:false:null</div>');
    assert.ok(captured !== null);
    const ctx: LocalModelsContextValue = captured;
    assert.equal(ctx.agentModel, '');
    assert.equal(ctx.localModels, undefined);
    assert.equal(ctx.scanningModels, false);
    assert.equal(ctx.updatingModel, false);
    assert.equal(ctx.modelActionError, null);
    assert.equal(typeof ctx.scanModels, 'function');
    assert.equal(typeof ctx.selectModel, 'function');
  });
});
