import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { i18nReady } from '@/i18n';
import '@/index.css';
import { applyBootPreferences } from '@/theme/preferences';
import App from '@/App';

// Preferencias (densidad/reduce-motion) antes del primer render.
applyBootPreferences();

// PWA offline: el SW solo cachea estáticos (la API es network-only).
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

// Un fallo cargando el idioma no puede dejar la app en blanco: sigue en inglés.
void i18nReady
  .catch(() => {})
  .then(() => {
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
  });
