import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { AuthProvider } from './contexts/AuthContext.tsx';
import './index.css';

declare global {
  interface Window {
    __APP_BOOTED__?: () => void;
    __CLEAR_APP_CACHE_AND_RELOAD__?: () => void;
  }
}

// Recover cleanly if a lazy/hashed chunk disappears right after a new deploy
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    window.__CLEAR_APP_CACHE_AND_RELOAD__?.();
  });
}

// Only register Service Worker in production builds.
// In development, proactively unregister any stale dev-sw.js left over from earlier visits
// so users never get trapped on a blank white screen caused by cached dev HTML.
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  if (import.meta.env.PROD) {
    registerSW({
      immediate: true,
      onOfflineReady() {
        // Cached assets are ready for offline launching on mobile
      },
      onRegisterError(err) {
        console.warn('SW register skipped:', err);
      },
    });
  } else {
    void navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.unregister())))
      .then((unregistered) => {
        if (unregistered.some(Boolean) && 'caches' in window) {
          return window.caches
            .keys()
            .then((keys) => Promise.all(keys.map((k) => window.caches.delete(k))));
        }
        return undefined;
      })
      .catch(() => {});
  }
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <ErrorBoundary>
        <AuthProvider>
          <App />
        </AuthProvider>
      </ErrorBoundary>
    </StrictMode>
  );
  // Signal index.html boot watchdog that React mounted successfully
  window.__APP_BOOTED__?.();
}
