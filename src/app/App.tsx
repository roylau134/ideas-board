import { COLUMNS } from '../shared/types';
import { BoardColumn } from './components/BoardColumn';
import { BoardHeader } from './components/BoardHeader';
import { CardModal } from './components/CardModal';
import { NewCardModal } from './components/NewCardModal';
import { SettingsModal } from './components/SettingsModal';
import { StatusBanners } from './components/StatusBanners';
import * as appStyles from './App.css';
import { BoardProvider } from './context/BoardContext/BoardContext';
import { CardDragProvider } from './context/CardDragContext/CardDragContext';
import { LocalModelsProvider } from './context/LocalModelsContext/LocalModelsContext';
import { ModalProvider, useModals } from './context/ModalContext/ModalContext';

function BoardShell() {
  const { showNewCard, showSettings, selectedCard } = useModals();

  return (
    <div className={appStyles.app}>
      <BoardHeader />
      <StatusBanners />

      <main className={appStyles.board} data-testid="board">
        {COLUMNS.map((col) => (
          <BoardColumn key={col.id} column={col} />
        ))}
      </main>

      {showNewCard && <NewCardModal />}
      {showSettings && <SettingsModal />}
      {selectedCard && <CardModal card={selectedCard} />}
    </div>
  );
}

export default function App() {
  return (
    <BoardProvider>
      <LocalModelsProvider>
        <ModalProvider>
          <CardDragProvider>
            <BoardShell />
          </CardDragProvider>
        </ModalProvider>
      </LocalModelsProvider>
    </BoardProvider>
  );
}
