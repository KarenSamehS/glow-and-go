import '@fontsource-variable/dm-sans/wght.css';
import '@fontsource/shrikhand/latin.css';
import './index.css';
import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createQueryClient } from './api/query-client.ts';
import { Root } from './Root.tsx';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={createQueryClient()}>
      <Root />
    </QueryClientProvider>
  </StrictMode>,
);
