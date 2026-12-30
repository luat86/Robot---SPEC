import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  clampStr,
  db,
  handleFirestoreError,
  OperationType,
  safeId,
} from './firebase';
import {
  DocumentAuditResult,
  GroundingSource,
  QCMessage,
  QCSession,
  SavedStandard,
  StandardStatus,
} from '../types/qc';

const MAX_SESSIONS = 50;
const MAX_MESSAGES_PER_SESSION = 100;
const MAX_STANDARDS = 100;

const VALID_STANDARD_STATUSES: StandardStatus[] = [
  'VALID',
  'REPLACED',
  'AMENDED',
  'MISSING',
  'UNKNOWN',
];

function sanitizeSources(sources?: GroundingSource[]): GroundingSource[] | undefined {
  if (!Array.isArray(sources) || sources.length === 0) return undefined;
  return sources.slice(0, 20).map((s) => ({
    title: clampStr(s?.title, 200),
    uri: clampStr(s?.uri, 500),
  }));
}

function sanitizeAudit(audit?: DocumentAuditResult | null): DocumentAuditResult | null {
  if (!audit || typeof audit !== 'object') return null;
  const items = Array.isArray(audit.items) ? audit.items.slice(0, 50) : [];
  const result: DocumentAuditResult = {
    overallStatus: audit.overallStatus === 'NEEDS_UPDATE' ? 'NEEDS_UPDATE' : 'UP_TO_DATE',
    summary: clampStr(audit.summary, 4000),
    items: items.map((it) => ({
      code: clampStr(it?.code, 100),
      name: clampStr(it?.name, 300),
      status: VALID_STANDARD_STATUSES.includes(it?.status) ? it.status : 'UNKNOWN',
      statusLabel: clampStr(it?.statusLabel, 80),
      latestCode: it?.latestCode ? clampStr(it.latestCode, 100) : '',
      reason: clampStr(it?.reason, 1000),
    })),
    checkedAt: typeof audit.checkedAt === 'number' ? audit.checkedAt : Date.now(),
  };
  const srcs = sanitizeSources(audit.sources);
  if (srcs) result.sources = srcs;
  return result;
}

function toEpochMs(ts: any): number {
  if (ts && typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts === 'number') return ts;
  return Date.now();
}

export async function loadUserSessionsWithMessages(uid: string): Promise<QCSession[]> {
  const sessionsPath = `users/${uid}/sessions`;
  try {
    const q = query(
      collection(db, sessionsPath),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(MAX_SESSIONS)
    );
    const snap = await getDocs(q);
    const sessions: QCSession[] = [];

    for (const sDoc of snap.docs) {
      const sData = sDoc.data();
      const msgsPath = `${sessionsPath}/${sDoc.id}/messages`;
      let messages: QCMessage[] = [];
      const stamps: Record<string, string> = {};

      try {
        const mq = query(
          collection(db, msgsPath),
          where('ownerId', '==', uid),
          orderBy('seq', 'asc'),
          limit(MAX_MESSAGES_PER_SESSION)
        );
        const mSnap = await getDocs(mq);
        messages = mSnap.docs.map((mDoc) => {
          const m = mDoc.data();
          if (m.stamp === 'CHECKED' || m.stamp === 'APPROVED') {
            stamps[mDoc.id] = m.stamp;
          }
          const msg: QCMessage = {
            id: mDoc.id,
            role: m.role === 'model' ? 'model' : 'user',
            content: typeof m.content === 'string' ? m.content : '',
          };
          if (Array.isArray(m.sources)) msg.sources = m.sources;
          if (m.standardAudit) msg.standardAudit = m.standardAudit;
          if (typeof m.standardsUpdatedAt === 'number') msg.standardsUpdatedAt = m.standardsUpdatedAt;
          return msg;
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, msgsPath);
      }

      sessions.push({
        id: sDoc.id,
        title: clampStr(sData.title, 200) || 'HỒ SƠ MỚI',
        projectName: clampStr(sData.projectName, 200),
        projectCategory: clampStr(sData.projectCategory, 200),
        messages,
        stamps,
        updatedAt: toEpochMs(sData.updatedAt),
      });
    }

    return sessions;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, sessionsPath);
  }
}

export async function createSessionDoc(
  uid: string,
  session: { id: string; title: string; projectName?: string; projectCategory?: string }
): Promise<string> {
  const id = safeId(session.id);
  const path = `users/${uid}/sessions/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'sessions', id), {
      id,
      ownerId: uid,
      title: clampStr(session.title.trim() || 'HỒ SƠ MỚI', 200),
      projectName: clampStr(session.projectName || '', 200),
      projectCategory: clampStr(session.projectCategory || '', 200),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateSessionMeta(
  uid: string,
  sessionId: string,
  patch: { title?: string; projectName?: string; projectCategory?: string }
): Promise<void> {
  const id = safeId(sessionId);
  const path = `users/${uid}/sessions/${id}`;
  try {
    const updatePayload: Record<string, any> = { updatedAt: serverTimestamp() };
    if (patch.title !== undefined) {
      updatePayload.title = clampStr(patch.title.trim() || 'HỒ SƠ MỚI', 200);
    }
    if (patch.projectName !== undefined) {
      updatePayload.projectName = clampStr(patch.projectName, 200);
    }
    if (patch.projectCategory !== undefined) {
      updatePayload.projectCategory = clampStr(patch.projectCategory, 200);
    }
    await updateDoc(doc(db, 'users', uid, 'sessions', id), updatePayload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteSessionWithMessages(uid: string, sessionId: string): Promise<void> {
  const id = safeId(sessionId);
  const msgsPath = `users/${uid}/sessions/${id}/messages`;
  const sessionPath = `users/${uid}/sessions/${id}`;
  try {
    const mq = query(
      collection(db, msgsPath),
      where('ownerId', '==', uid),
      limit(MAX_MESSAGES_PER_SESSION)
    );
    const mSnap = await getDocs(mq);
    const batch = writeBatch(db);
    mSnap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, 'users', uid, 'sessions', id));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, sessionPath);
  }
}

export async function createMessageDoc(
  uid: string,
  sessionId: string,
  msg: QCMessage,
  seq: number,
  stamp: 'NONE' | 'CHECKED' | 'APPROVED' = 'NONE'
): Promise<void> {
  const sId = safeId(sessionId);
  const mId = safeId(msg.id);
  const path = `users/${uid}/sessions/${sId}/messages/${mId}`;
  try {
    const payload: Record<string, any> = {
      id: mId,
      ownerId: uid,
      sessionId: sId,
      role: msg.role === 'model' ? 'model' : 'user',
      content: clampStr(msg.content, 100000),
      stamp,
      seq: Math.min(Math.max(0, Math.floor(seq)), 1000000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    const srcs = sanitizeSources(msg.sources);
    if (srcs) payload.sources = srcs;
    const audit = sanitizeAudit(msg.standardAudit);
    if (audit) payload.standardAudit = audit;
    if (typeof msg.standardsUpdatedAt === 'number') {
      payload.standardsUpdatedAt = msg.standardsUpdatedAt;
    }
    await setDoc(doc(db, 'users', uid, 'sessions', sId, 'messages', mId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateMessageStamp(
  uid: string,
  sessionId: string,
  messageId: string,
  stamp: 'NONE' | 'CHECKED' | 'APPROVED'
): Promise<void> {
  const sId = safeId(sessionId);
  const mId = safeId(messageId);
  const path = `users/${uid}/sessions/${sId}/messages/${mId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'sessions', sId, 'messages', mId), {
      stamp,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateMessageAudit(
  uid: string,
  sessionId: string,
  messageId: string,
  audit: DocumentAuditResult
): Promise<void> {
  const sId = safeId(sessionId);
  const mId = safeId(messageId);
  const path = `users/${uid}/sessions/${sId}/messages/${mId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'sessions', sId, 'messages', mId), {
      standardAudit: sanitizeAudit(audit),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateMessageContentAfterStandards(
  uid: string,
  sessionId: string,
  messageId: string,
  content: string,
  sources?: GroundingSource[],
  audit?: DocumentAuditResult | null
): Promise<void> {
  const sId = safeId(sessionId);
  const mId = safeId(messageId);
  const path = `users/${uid}/sessions/${sId}/messages/${mId}`;
  try {
    const payload: Record<string, any> = {
      content: clampStr(content, 100000),
      standardsUpdatedAt: Date.now(),
      updatedAt: serverTimestamp(),
    };
    const srcs = sanitizeSources(sources);
    if (srcs) payload.sources = srcs;
    if (audit !== undefined) payload.standardAudit = sanitizeAudit(audit);
    await updateDoc(doc(db, 'users', uid, 'sessions', sId, 'messages', mId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function loadUserStandards(uid: string): Promise<SavedStandard[]> {
  const path = `users/${uid}/standards`;
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(MAX_STANDARDS)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        code: clampStr(data.code, 80),
        name: clampStr(data.name, 300),
        status: VALID_STANDARD_STATUSES.includes(data.status) ? data.status : 'UNKNOWN',
        statusLabel: clampStr(data.statusLabel, 80),
        note: clampStr(data.note, 1000),
        updatedAt: toEpochMs(data.updatedAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function upsertStandardDoc(
  uid: string,
  standard: Omit<SavedStandard, 'updatedAt'> & { isNew: boolean }
): Promise<void> {
  const id = safeId(standard.id);
  const path = `users/${uid}/standards/${id}`;
  try {
    const base = {
      code: clampStr(standard.code.trim().toUpperCase(), 80) || 'TCVN',
      name: clampStr(standard.name.trim() || 'Tiêu chuẩn áp dụng', 300),
      status: VALID_STANDARD_STATUSES.includes(standard.status) ? standard.status : 'UNKNOWN',
      statusLabel: clampStr(standard.statusLabel.trim() || 'Còn hiệu lực', 80),
      note: clampStr(standard.note || '', 1000),
      updatedAt: serverTimestamp(),
    };
    if (standard.isNew) {
      await setDoc(doc(db, 'users', uid, 'standards', id), {
        id,
        ownerId: uid,
        ...base,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'users', uid, 'standards', id), base);
    }
  } catch (err) {
    handleFirestoreError(
      err,
      standard.isNew ? OperationType.CREATE : OperationType.UPDATE,
      path
    );
  }
}

export async function deleteStandardDoc(uid: string, standardId: string): Promise<void> {
  const id = safeId(standardId);
  const path = `users/${uid}/standards/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'standards', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function importLocalSessionsToFirestore(
  uid: string,
  localSessions: QCSession[],
  localStandards: SavedStandard[]
): Promise<number> {
  let importedCount = 0;
  for (const s of localSessions.slice(0, 20)) {
    const sid = safeId(s.id);
    const batch = writeBatch(db);
    const sessionRef = doc(db, 'users', uid, 'sessions', sid);
    batch.set(sessionRef, {
      id: sid,
      ownerId: uid,
      title: clampStr((s.title || 'HỒ SƠ MỚI').trim(), 200),
      projectName: clampStr(s.projectName || '', 200),
      projectCategory: clampStr(s.projectCategory || '', 200),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const msgs = Array.isArray(s.messages) ? s.messages.slice(0, 40) : [];
    msgs.forEach((m, idx) => {
      const mid = safeId(m.id);
      const stampRaw = s.stamps?.[m.id];
      const stamp: 'NONE' | 'CHECKED' | 'APPROVED' =
        stampRaw === 'CHECKED' || stampRaw === 'APPROVED' ? stampRaw : 'NONE';
      const payload: Record<string, any> = {
        id: mid,
        ownerId: uid,
        sessionId: sid,
        role: m.role === 'model' ? 'model' : 'user',
        content: clampStr(m.content || '', 100000),
        stamp,
        seq: idx,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      const srcs = sanitizeSources(m.sources);
      if (srcs) payload.sources = srcs;
      const audit = sanitizeAudit(m.standardAudit);
      if (audit) payload.standardAudit = audit;
      if (typeof m.standardsUpdatedAt === 'number') {
        payload.standardsUpdatedAt = m.standardsUpdatedAt;
      }
      batch.set(doc(db, 'users', uid, 'sessions', sid, 'messages', mid), payload);
    });
    try {
      await batch.commit();
      importedCount += 1;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}/sessions/${sid}`);
    }
  }

  for (const std of localStandards.slice(0, 50)) {
    await upsertStandardDoc(uid, { ...std, isNew: true });
  }
  return importedCount;
}
