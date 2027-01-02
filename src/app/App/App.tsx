import { Box } from 'braid-design-system';

import { COLUMNS } from '../../shared/types';
import { BoardColumn } from '../components/BoardColumn/BoardColumn';
import { BoardHeader } from '../components/BoardHeader/BoardHeader';
import { CardModal } from '../components/CardModal/CardModal';
import { NewCardModal } from '../components/NewCardModal';
import { SettingsModal } from '../components/SettingsModal/SettingsModal';
import { StatusBanners } from '../components/StatusBanners/StatusBanners';
import { BoardProvider } from '../context/BoardContext/BoardContext';
import { CardDragProvider } from '../context/CardDragContext/CardDragContext';
import { LocalModelsProvider } from '../context/LocalModelsContext/LocalModelsContext';
import { ModalProvider, useModals } from '../context/ModalContext/ModalContext';

import * as appStyles from './App.css';

const BoardShell = () => {
  const { showNewCard, showSettings, selectedCard } = useModals();

  return (
    <Box className={appStyles.app}>
      <BoardHeader />
      <StatusBanners />

      <Box component="main" className={appStyles.board} data-testid="board">
        {COLUMNS.map((col) => (
          <BoardColumn key={col.id} column={col} />
        ))}
      </Box>

      {showNewCard && <NewCardModal />}
      {showSettings && <SettingsModal />}
      {selectedCard && <CardModal card={selectedCard} />}
    </Box>
  );
};

const App = () => {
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
};

export default App;
