import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import './index.css';
import { registerDefaultDocumentAdapters } from '@/services/runtime';
import { App } from './App';

registerDefaultDocumentAdapters();

// Recover gracefully from stale Service Worker / lazy-chunk 404 errors after a new deploy.
const PRELOAD_RELOAD_KEY = 'briefora_preload_reload_once';
window.addEventListener('vite:preloadError', (event) => {
  try {
    if (sessionStorage.getItem(PRELOAD_RELOAD_KEY) === '1') {
      return;
    }
    sessionStorage.setItem(PRELOAD_RELOAD_KEY, '1');
  } catch {
    // Ignore storage failures and fall through to reload.
  }
  event.preventDefault();
  window.location.reload();
});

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
