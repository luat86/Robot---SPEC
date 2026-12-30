import { QCImageAttachment } from '../types/qc';

export const MAX_IMAGES_PER_MESSAGE = 4;
const MAX_SOURCE_BYTES = 15 * 1024 * 1024; // 15 MB
const MAX_DIMENSION = 1280;
const INITIAL_QUALITY = 0.76;
const FALLBACK_QUALITY = 0.58;
const TARGET_MAX_DATA_URL_LEN = 550_000; // ~400 KB raw binary

const IMAGE_DB_NAME = 'ai_spec_media_v1';
const IMAGE_STORE_NAME = 'message_images';

export function isMobileCameraPreferred(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isMobileUA = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  const isCoarsePointer = window.matchMedia?.('(pointer: coarse)')?.matches ?? false;
  return isMobileUA || isCoarsePointer;
}

export function parseDataUrl(
  dataUrl: string
): { mimeType: 'image/jpeg' | 'image/png' | 'image/webp'; data: string } | null {
  if (typeof dataUrl !== 'string') return null;
  const match = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  return {
    mimeType: match[1] as 'image/jpeg' | 'image/png' | 'image/webp',
    data: match[2],
  };
}

function generateImageId(): string {
  return `img_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Không thể đọc định dạng ảnh này.'));
    img.src = src;
  });
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Không thể đọc dữ liệu ảnh.'));
    };
    reader.onerror = () => reject(new Error('Không thể đọc dữ liệu ảnh.'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Resize and compress a captured or uploaded image to a compact JPEG data URL
 * so it uploads fast on 4G and fits safely inside API request limits.
 */
export async function compressImageFile(
  file: File | Blob,
  customName?: string
): Promise<QCImageAttachment> {
  const mime = file.type || '';
  if (mime && !mime.startsWith('image/')) {
    throw new Error('Vui lòng chỉ chọn tệp hình ảnh (JPG, PNG, WEBP...).');
  }
  if (file.size > MAX_SOURCE_BYTES) {
    throw new Error('Kích thước ảnh vượt quá 15 MB. Vui lòng chọn ảnh nhẹ hơn.');
  }

  const rawDataUrl = await readBlobAsDataUrl(file);
  const img = await loadHtmlImage(rawDataUrl);

  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (!srcW || !srcH) {
    throw new Error('Ảnh không hợp lệ hoặc bị hỏng.');
  }

  const scale = Math.min(1, MAX_DIMENSION / Math.max(srcW, srcH));
  const targetW = Math.max(1, Math.round(srcW * scale));
  const targetH = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Trình duyệt không hỗ trợ xử lý hình ảnh.');
  }

  // White background avoids black fill when converting transparent PNGs to JPEG
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);

  let dataUrl = canvas.toDataURL('image/jpeg', INITIAL_QUALITY);
  if (dataUrl.length > TARGET_MAX_DATA_URL_LEN) {
    dataUrl = canvas.toDataURL('image/jpeg', FALLBACK_QUALITY);
  }

  const fallbackName =
    customName ||
    (file instanceof File && file.name ? file.name : `anh-${new Date().getTime()}.jpg`);
  const cleanName = fallbackName.replace(/\.[^.]+$/, '') + '.jpg';

  return {
    id: generateImageId(),
    name: cleanName.slice(0, 120),
    mimeType: 'image/jpeg',
    dataUrl,
    width: targetW,
    height: targetH,
  };
}

// ------------------------------------------------------------------
// IndexedDB local media store (avoids Firestore 1 MB & localStorage 5 MB limits)
// ------------------------------------------------------------------
function openMediaDB(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const request = indexedDB.open(IMAGE_DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(IMAGE_STORE_NAME)) {
          db.createObjectStore(IMAGE_STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveMessageImages(
  messageId: string,
  images: QCImageAttachment[]
): Promise<void> {
  if (!messageId || !images.length) return;
  const db = await openMediaDB();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IMAGE_STORE_NAME, 'readwrite');
      tx.objectStore(IMAGE_STORE_NAME).put(images, messageId);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function loadImagesForMessages(
  messageIds: string[]
): Promise<Record<string, QCImageAttachment[]>> {
  const result: Record<string, QCImageAttachment[]> = {};
  if (!messageIds.length) return result;
  const db = await openMediaDB();
  if (!db) return result;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IMAGE_STORE_NAME, 'readonly');
      const store = tx.objectStore(IMAGE_STORE_NAME);
      for (const id of messageIds) {
        const req = store.get(id);
        req.onsuccess = () => {
          if (Array.isArray(req.result) && req.result.length > 0) {
            result[id] = req.result as QCImageAttachment[];
          }
        };
      }
      tx.oncomplete = () => {
        db.close();
        resolve(result);
      };
      tx.onerror = () => {
        db.close();
        resolve(result);
      };
    } catch {
      db.close();
      resolve(result);
    }
  });
}

export async function deleteImagesForMessages(messageIds: string[]): Promise<void> {
  if (!messageIds.length) return;
  const db = await openMediaDB();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IMAGE_STORE_NAME, 'readwrite');
      const store = tx.objectStore(IMAGE_STORE_NAME);
      for (const id of messageIds) {
        store.delete(id);
      }
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}
