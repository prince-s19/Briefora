import './index.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import { registerDefaultDocumentAdapters } from '@/services/runtime';
import { App } from './App';

registerDefaultDocumentAdapters();

if ('serviceWorker' in navigator) {
  registerSW({ immediate: true });
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element #root not found');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
