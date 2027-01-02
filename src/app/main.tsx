import 'braid-design-system/reset';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BraidProvider } from 'braid-design-system';
import seekJobs from 'braid-design-system/themes/seekJobs';
import './styles/base.css';
import App from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BraidProvider theme={seekJobs}>
      <App />
    </BraidProvider>
  </StrictMode>,
);
