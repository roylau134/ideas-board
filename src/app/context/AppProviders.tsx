import type { ReactNode } from 'react';
import { BoardStateProvider } from './BoardStateContext';
import { BoardUiProvider } from './BoardUiContext';
import { LocalModelsProvider } from './LocalModelsContext';

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <BoardStateProvider>
      <LocalModelsProvider>
        <BoardUiProvider>{children}</BoardUiProvider>
      </LocalModelsProvider>
    </BoardStateProvider>
  );
}
