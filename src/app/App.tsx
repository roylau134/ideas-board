import { COLUMNS } from '../shared/types';
import { BoardColumn } from './components/BoardColumn';
import { BoardHeader } from './components/BoardHeader';
import { CardModal } from './components/CardModal';
import { NewCardModal } from './components/NewCardModal';
import { SettingsModal } from './components/SettingsModal';
import { StatusBanners } from './components/StatusBanners';
import { AppProviders } from './context/AppProviders';
import { useBoardUi } from './context/BoardUiContext';

function BoardShell() {
  const { showNewCard, showSettings, selectedCard } = useBoardUi();

  return (
    <div className="app">
      <BoardHeader />
      <StatusBanners />

      <main className="board">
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
    <AppProviders>
      <BoardShell />
    </AppProviders>
  );
}
