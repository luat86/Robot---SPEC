export type AppMode = 'saas' | 'standalone';

/**
 * Dual-deployment mode controlled at build time via VITE_APP_MODE:
 * - "saas" (default): Central shared link with Firebase Auth, Admin approval, Firestore sync & daily quota.
 * - "standalone": Self-contained single-company build (bán đứt) with no login, local storage & JSON backup.
 *
 * Pair VITE_APP_MODE=standalone with server env APP_MODE=standalone.
 */
export const APP_MODE: AppMode =
  import.meta.env.VITE_APP_MODE === 'standalone' ? 'standalone' : 'saas';

export const IS_STANDALONE = APP_MODE === 'standalone';
export const IS_SAAS = !IS_STANDALONE;

export const BRAND_NAME: string =
  typeof import.meta.env.VITE_APP_TITLE === 'string' && import.meta.env.VITE_APP_TITLE.trim()
    ? import.meta.env.VITE_APP_TITLE.trim()
    : 'AI - SPEC';

export const COMPANY_NAME: string =
  typeof import.meta.env.VITE_COMPANY_NAME === 'string'
    ? import.meta.env.VITE_COMPANY_NAME.trim()
    : '';
