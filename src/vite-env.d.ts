/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface Window {
  __APP_BOOTED__?: () => void;
  __CLEAR_APP_CACHE_AND_RELOAD__?: () => void;
}
