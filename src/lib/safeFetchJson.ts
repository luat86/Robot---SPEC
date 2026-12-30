/**
 * Safely reads a fetch Response as text first, surfaces clear server errors
 * even when proxies/serverless platforms return HTML or plain text, and parses JSON safely.
 */
export async function readSafeJson<T = any>(res: Response): Promise<T> {
  const text = await res.text();

  if (!res.ok) {
    let serverMsg: string | undefined;
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object') {
        if (typeof parsed.error === 'string' && parsed.error.trim()) {
          serverMsg = parsed.error.trim();
        } else if (typeof parsed.message === 'string' && parsed.message.trim()) {
          serverMsg = parsed.message.trim();
        }
      }
    } catch {
      // Non-JSON error response (e.g. HTML 500/502/504 page from Vercel)
    }
    throw new Error(serverMsg || `Lỗi máy chủ (${res.status}): ${text.slice(0, 120)}`);
  }

  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error('Phản hồi từ máy chủ không đúng định dạng JSON.');
  }
}
