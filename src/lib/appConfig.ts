export type AppMode = 'saas' | 'standalone';

/**
 * Dual-deployment mode controlled at build time via VITE_APP_MODE:
 * - "standalone" (mặc định): Mở dùng ngay không cần đăng nhập, lưu cục bộ & sao lưu JSON.
 * - "saas": Bật Firebase Auth, Admin duyệt, Firestore sync & giới hạn lượt.
 *
 * Pair VITE_APP_MODE with server env APP_MODE.
 */
export const APP_MODE: AppMode =
  import.meta.env.VITE_APP_MODE === 'saas' ? 'saas' : 'standalone';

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
