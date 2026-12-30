import {
  DocumentAuditResult,
  GroundingSource,
  QCMessage,
  QCSession,
  SavedStandard,
} from '../types/qc';
import {
  createMessageDoc,
  createSessionDoc,
  deleteSessionWithMessages,
  deleteStandardDoc,
  loadUserSessionsWithMessages,
  loadUserStandards,
  updateMessageAudit,
  updateMessageContentAfterStandards,
  updateMessageStamp,
  updateSessionMeta,
  upsertStandardDoc,
} from './qcFirestore';

const LOCAL_SESSIONS_KEY = 'qc_final_v1';
const LOCAL_STANDARDS_KEY = 'qc_saved_standards';
const LOCAL_PROJECT_NAME_KEY = 'qc_project_name';
const LOCAL_PROJECT_CAT_KEY = 'qc_project_category';

export interface StandaloneBackupPayload {
  version: 1;
  exportedAt: string;
  projectName: string;
  projectCategory: string;
  sessions: QCSession[];
  savedStandards: SavedStandard[];
}

export function loadLocalSessions(): QCSession[] {
  try {
    const raw = localStorage.getItem(LOCAL_SESSIONS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalSessions(sessions: QCSession[]): void {
  try {
    const slim = sessions.map((s) => ({
      ...s,
      messages: Array.isArray(s.messages)
        ? s.messages.map(({ images: _images, ...rest }) => rest)
        : [],
    }));
    localStorage.setItem(LOCAL_SESSIONS_KEY, JSON.stringify(slim));
  } catch (err) {
    console.warn('Could not save sessions to localStorage:', err);
  }
}

export function loadLocalStandards(): SavedStandard[] {
  try {
    const raw = localStorage.getItem(LOCAL_STANDARDS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalStandards(standards: SavedStandard[]): void {
  try {
    localStorage.setItem(LOCAL_STANDARDS_KEY, JSON.stringify(standards));
  } catch (err) {
    console.warn('Could not save standards to localStorage:', err);
  }
}

export async function loadAllData(
  isStandalone: boolean,
  uid: string
): Promise<{ sessions: QCSession[]; standards: SavedStandard[] }> {
  if (isStandalone) {
    return {
      sessions: loadLocalSessions(),
      standards: loadLocalStandards(),
    };
  }
  const [sessions, standards] = await Promise.all([
    loadUserSessionsWithMessages(uid),
    loadUserStandards(uid),
  ]);
  return { sessions, standards };
}

export const qcStorage = {
  async createSession(
    isStandalone: boolean,
    uid: string,
    session: { id: string; title: string; projectName?: string; projectCategory?: string }
  ) {
    if (isStandalone) return;
    await createSessionDoc(uid, session);
  },

  async updateSession(
    isStandalone: boolean,
    uid: string,
    sessionId: string,
    patch: { title?: string; projectName?: string; projectCategory?: string }
  ) {
    if (isStandalone) return;
    await updateSessionMeta(uid, sessionId, patch);
  },

  async deleteSession(isStandalone: boolean, uid: string, sessionId: string) {
    if (isStandalone) return;
    await deleteSessionWithMessages(uid, sessionId);
  },

  async createMessage(
    isStandalone: boolean,
    uid: string,
    sessionId: string,
    msg: QCMessage,
    seq: number,
    stamp: 'NONE' | 'CHECKED' | 'APPROVED' = 'NONE'
  ) {
    if (isStandalone) return;
    await createMessageDoc(uid, sessionId, msg, seq, stamp);
  },

  async updateStamp(
    isStandalone: boolean,
    uid: string,
    sessionId: string,
    messageId: string,
    stamp: 'NONE' | 'CHECKED' | 'APPROVED'
  ) {
    if (isStandalone) return;
    await updateMessageStamp(uid, sessionId, messageId, stamp);
  },

  async updateAudit(
    isStandalone: boolean,
    uid: string,
    sessionId: string,
    messageId: string,
    audit: DocumentAuditResult
  ) {
    if (isStandalone) return;
    await updateMessageAudit(uid, sessionId, messageId, audit);
  },

  async updateContentAfterStandards(
    isStandalone: boolean,
    uid: string,
    sessionId: string,
    messageId: string,
    content: string,
    sources?: GroundingSource[],
    audit?: DocumentAuditResult | null
  ) {
    if (isStandalone) return;
    await updateMessageContentAfterStandards(uid, sessionId, messageId, content, sources, audit);
  },

  async upsertStandard(
    isStandalone: boolean,
    uid: string,
    standard: Omit<SavedStandard, 'updatedAt'> & { isNew: boolean }
  ) {
    if (isStandalone) return;
    await upsertStandardDoc(uid, standard);
  },

  async deleteStandard(isStandalone: boolean, uid: string, standardId: string) {
    if (isStandalone) return;
    await deleteStandardDoc(uid, standardId);
  },
};

export function downloadBackupJson(
  sessions: QCSession[],
  savedStandards: SavedStandard[],
  projectName: string,
  projectCategory: string
): void {
  const payload: StandaloneBackupPayload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    projectName,
    projectCategory,
    sessions,
    savedStandards,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const dateStamp = new Date().toISOString().slice(0, 10);
  const link = document.createElement('a');
  link.href = url;
  link.download = `AI-SPEC-Backup-${dateStamp}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function parseBackupJson(rawText: string): StandaloneBackupPayload {
  const parsed = JSON.parse(rawText);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('File sao lưu không hợp lệ.');
  }
  const sessions: QCSession[] = Array.isArray(parsed.sessions)
    ? parsed.sessions.filter(
        (s: any) =>
          s && typeof s.id === 'string' && typeof s.title === 'string' && Array.isArray(s.messages)
      )
    : [];
  const savedStandards: SavedStandard[] = Array.isArray(parsed.savedStandards)
    ? parsed.savedStandards.filter(
        (st: any) => st && typeof st.id === 'string' && typeof st.code === 'string'
      )
    : [];
  return {
    version: 1,
    exportedAt:
      typeof parsed.exportedAt === 'string' ? parsed.exportedAt : new Date().toISOString(),
    projectName: typeof parsed.projectName === 'string' ? parsed.projectName : '',
    projectCategory: typeof parsed.projectCategory === 'string' ? parsed.projectCategory : '',
    sessions,
    savedStandards,
  };
}

export {
  LOCAL_SESSIONS_KEY,
  LOCAL_STANDARDS_KEY,
  LOCAL_PROJECT_NAME_KEY,
  LOCAL_PROJECT_CAT_KEY,
};
