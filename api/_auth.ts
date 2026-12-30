import fs from 'fs';
import path from 'path';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

export interface VerifiedRequestUser {
  uid: string;
  email?: string;
  emailVerified?: boolean;
  mode: 'saas' | 'standalone';
}

// Lightweight per-IP sliding window limit for standalone mode to prevent accidental loops
const standaloneHits = new Map<string, number[]>();
const STANDALONE_WINDOW_MS = 60_000;
const STANDALONE_MAX_PER_MIN = 60;

function checkStandaloneRateLimit(req: any): boolean {
  const forwarded = String(req?.headers?.['x-forwarded-for'] || '').split(',')[0].trim();
  const ip = forwarded || String(req?.socket?.remoteAddress || req?.ip || 'local');
  const now = Date.now();
  const recent = (standaloneHits.get(ip) || []).filter((t) => now - t < STANDALONE_WINDOW_MS);
  if (recent.length >= STANDALONE_MAX_PER_MIN) {
    standaloneHits.set(ip, recent);
    return false;
  }
  recent.push(now);
  standaloneHits.set(ip, recent);
  return true;
}

function getFirebaseProjectId(): string | null {
  try {
    const configPath = path.join(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw);
    const id = typeof parsed?.projectId === 'string' ? parsed.projectId.trim() : '';
    if (!id || id === 'remixed-project-id') return null;
    return id;
  } catch {
    return null;
  }
}

export async function verifyRequestUser(
  req: any,
  res: any
): Promise<VerifiedRequestUser | null> {
  // Default to no-login standalone mode (rate-limited per IP).
  // Require Firebase ID token verification when APP_MODE is explicitly set to "saas".
  if (process.env.APP_MODE !== 'saas') {
    if (!checkStandaloneRateLimit(req)) {
      res.status(429).json({
        error: 'Quá nhiều yêu cầu trong 1 phút. Vui lòng chờ ít giây rồi thử lại.',
      });
      return null;
    }
    return {
      uid: 'standalone-local',
      email: 'standalone@local',
      emailVerified: true,
      mode: 'standalone',
    };
  }

  const projectId = getFirebaseProjectId();
  if (!projectId) {
    res.status(500).json({ error: 'Cấu hình xác thực máy chủ chưa sẵn sàng.' });
    return null;
  }

  const header = String(req?.headers?.authorization || '');
  if (!header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Vui lòng đăng nhập để sử dụng tính năng này.' });
    return null;
  }

  const token = header.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Phiên đăng nhập không hợp lệ.' });
    return null;
  }

  try {
    // Verifying ID tokens with verifyIdToken(token) requires NO IAM on any Firebase project.
    const app = getApps().length ? getApp() : initializeApp({ projectId });
    const decoded = await getAuth(app).verifyIdToken(token);
    if (!decoded?.uid) {
      res.status(401).json({ error: 'Phiên đăng nhập không hợp lệ.' });
      return null;
    }
    if (!decoded.email_verified) {
      res.status(403).json({ error: 'Vui lòng xác minh địa chỉ email trước khi sử dụng.' });
      return null;
    }
    return {
      uid: decoded.uid,
      email: decoded.email,
      emailVerified: decoded.email_verified,
      mode: 'saas',
    };
  } catch {
    res.status(401).json({ error: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.' });
    return null;
  }
}
