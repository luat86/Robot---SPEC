import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  User,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  updateProfile,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  OperationType,
  auth,
  clampStr,
  db,
  getUtcDateString,
  googleProvider,
  handleFirestoreError,
} from '../lib/firebase';
import { IS_STANDALONE } from '../lib/appConfig';

export type AccountStatus = 'pending' | 'active' | 'locked';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  status: AccountStatus;
  dailyLimit: number;
  usedToday: number;
  lastUsageDate: string;
  totalUsed: number;
  note: string;
  createdAtMs: number;
  updatedAtMs: number;
}

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  authReady: boolean;
  profileLoading: boolean;
  profileError: string | null;
  isAdmin: boolean;
  effectiveUsedToday: number;
  remainingToday: number;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (email: string, password: string, displayName: string) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  refreshUserVerification: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
  getIdToken: () => Promise<string>;
  consumeQuota: () => Promise<{ ok: boolean; reason?: string }>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function parseProfile(uid: string, data: Record<string, any>): UserProfile {
  const status: AccountStatus =
    data.status === 'active' || data.status === 'locked' ? data.status : 'pending';
  return {
    uid,
    email: typeof data.email === 'string' ? data.email : '',
    displayName: typeof data.displayName === 'string' ? data.displayName : '',
    photoURL: typeof data.photoURL === 'string' ? data.photoURL : '',
    status,
    dailyLimit: typeof data.dailyLimit === 'number' ? data.dailyLimit : 0,
    usedToday: typeof data.usedToday === 'number' ? data.usedToday : 0,
    lastUsageDate: typeof data.lastUsageDate === 'string' ? data.lastUsageDate : getUtcDateString(),
    totalUsed: typeof data.totalUsed === 'number' ? data.totalUsed : 0,
    note: typeof data.note === 'string' ? data.note : '',
    createdAtMs:
      data.createdAt && typeof data.createdAt.toMillis === 'function'
        ? data.createdAt.toMillis()
        : Date.now(),
    updatedAtMs:
      data.updatedAt && typeof data.updatedAt.toMillis === 'function'
        ? data.updatedAt.toMillis()
        : Date.now(),
  };
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  const loadOrCreateProfile = useCallback(async (firebaseUser: User) => {
    setProfileLoading(true);
    setProfileError(null);

    try {
      const isBootstrapped =
        firebaseUser.emailVerified && firebaseUser.email === BOOTSTRAPPED_ADMIN_EMAIL;

      let adminFlag = isBootstrapped;
      if (!adminFlag && firebaseUser.emailVerified) {
        try {
          const adminSnap = await getDoc(doc(db, 'admins', firebaseUser.uid));
          adminFlag = adminSnap.exists();
        } catch {
          adminFlag = false;
        }
      }
      setIsAdmin(adminFlag);

      const userRef = doc(db, 'users', firebaseUser.uid);
      const userPath = `users/${firebaseUser.uid}`;
      let snap;
      try {
        snap = await getDoc(userRef);
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, userPath);
      }

      if (snap.exists()) {
        setProfile(parseProfile(firebaseUser.uid, snap.data()));
        return;
      }

      // Unverified email users cannot write to Firestore under rules — show verification screen first
      if (!firebaseUser.emailVerified) {
        setProfile(null);
        return;
      }

      const today = getUtcDateString();
      const newProfilePayload = {
        uid: firebaseUser.uid,
        email: clampStr(firebaseUser.email || '', 254),
        displayName: clampStr(
          firebaseUser.displayName || (firebaseUser.email ? firebaseUser.email.split('@')[0] : 'Người dùng'),
          120
        ),
        photoURL: clampStr(firebaseUser.photoURL || '', 500),
        status: isBootstrapped ? 'active' : 'pending',
        dailyLimit: isBootstrapped ? 500 : 10,
        usedToday: 0,
        lastUsageDate: today,
        totalUsed: 0,
        note: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      try {
        await setDoc(userRef, newProfilePayload);
        const createdSnap = await getDoc(userRef);
        if (createdSnap.exists()) {
          setProfile(parseProfile(firebaseUser.uid, createdSnap.data()));
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, userPath);
      }
    } catch (err: any) {
      let friendly = 'Không thể tải thông tin tài khoản. Vui lòng thử lại.';
      if (err instanceof Error) {
        try {
          const parsed = JSON.parse(err.message);
          if (String(parsed?.error || '').includes('Quota exceeded')) {
            friendly = 'Cơ sở dữ liệu đã đạt giới hạn miễn phí trong ngày.';
          }
        } catch {
          friendly = err.message;
        }
      }
      setProfileError(friendly);
    } finally {
      setProfileLoading(false);
    }
  }, []);

  useEffect(() => {
    if (IS_STANDALONE) {
      setUser(null);
      setProfile(null);
      setIsAdmin(false);
      setProfileError(null);
      setProfileLoading(false);
      setAuthReady(true);
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        void loadOrCreateProfile(nextUser);
      } else {
        setProfile(null);
        setIsAdmin(false);
        setProfileError(null);
        setProfileLoading(false);
      }
    });
    return unsubscribe;
  }, [loadOrCreateProfile]);

  const signInWithGoogle = async () => {
    await signInWithPopup(auth, googleProvider);
  };

  const signInWithEmail = async (email: string, password: string) => {
    await signInWithEmailAndPassword(auth, email.trim(), password);
  };

  const signUpWithEmail = async (email: string, password: string, displayName: string) => {
    const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
    const trimmedName = clampStr(displayName.trim(), 120);
    if (trimmedName) {
      await updateProfile(cred.user, { displayName: trimmedName });
    }
    await sendEmailVerification(cred.user);
    await loadOrCreateProfile(cred.user);
  };

  const resetPassword = async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim());
  };

  const resendVerificationEmail = async () => {
    if (!auth.currentUser) return;
    await sendEmailVerification(auth.currentUser);
  };

  const refreshUserVerification = async () => {
    if (!auth.currentUser) return;
    await reload(auth.currentUser);
    await auth.currentUser.getIdToken(true);
    setUser(auth.currentUser);
    await loadOrCreateProfile(auth.currentUser);
  };

  const refreshProfile = async () => {
    if (!auth.currentUser) return;
    await loadOrCreateProfile(auth.currentUser);
  };

  const signOut = async () => {
    await firebaseSignOut(auth);
  };

  const getIdToken = async () => {
    if (IS_STANDALONE) return '';
    if (!auth.currentUser) {
      throw new Error('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
    }
    return auth.currentUser.getIdToken();
  };

  const consumeQuota = async (): Promise<{ ok: boolean; reason?: string }> => {
    if (IS_STANDALONE) return { ok: true };
    const currentUser = auth.currentUser;
    if (!currentUser) return { ok: false, reason: 'Bạn chưa đăng nhập.' };

    const userRef = doc(db, 'users', currentUser.uid);
    const userPath = `users/${currentUser.uid}`;
    const today = getUtcDateString();

    try {
      const result = await runTransaction(db, async (tx) => {
        const snap = await tx.get(userRef);
        if (!snap.exists()) {
          return { ok: false as const, reason: 'Không tìm thấy hồ sơ tài khoản.' };
        }
        const data = snap.data();
        if (data.status !== 'active') {
          return {
            ok: false as const,
            reason:
              data.status === 'locked'
                ? 'Tài khoản của bạn đã bị khóa bởi quản trị viên.'
                : 'Tài khoản đang chờ quản trị viên kích hoạt.',
          };
        }
        const limitVal = typeof data.dailyLimit === 'number' ? data.dailyLimit : 0;
        const prevDate = typeof data.lastUsageDate === 'string' ? data.lastUsageDate : today;
        const prevUsed = typeof data.usedToday === 'number' ? data.usedToday : 0;
        const prevTotal = typeof data.totalUsed === 'number' ? data.totalUsed : 0;

        const nextUsedToday = today > prevDate ? 1 : prevUsed + 1;
        if (limitVal <= 0 || nextUsedToday > limitVal) {
          return {
            ok: false as const,
            reason: `Bạn đã dùng hết hạn mức ${limitVal} lượt hôm nay. Vui lòng quay lại vào ngày mai hoặc liên hệ Admin tăng giới hạn.`,
          };
        }

        tx.update(userRef, {
          usedToday: nextUsedToday,
          lastUsageDate: today,
          totalUsed: prevTotal + 1,
          updatedAt: serverTimestamp(),
        });

        return {
          ok: true as const,
          nextUsedToday,
          nextTotal: prevTotal + 1,
          nextDate: today,
        };
      });

      if (result.ok) {
        setProfile((prev) =>
          prev
            ? {
                ...prev,
                usedToday: result.nextUsedToday,
                lastUsageDate: result.nextDate,
                totalUsed: result.nextTotal,
              }
            : prev
        );
        return { ok: true };
      }
      return result;
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, userPath);
    }
  };

  const today = getUtcDateString();
  const effectiveUsedToday =
    profile && profile.lastUsageDate === today ? profile.usedToday : 0;
  const remainingToday = profile
    ? Math.max(0, profile.dailyLimit - effectiveUsedToday)
    : 0;

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        authReady,
        profileLoading,
        profileError,
        isAdmin,
        effectiveUsedToday,
        remainingToday,
        signInWithGoogle,
        signInWithEmail,
        signUpWithEmail,
        resetPassword,
        resendVerificationEmail,
        refreshUserVerification,
        refreshProfile,
        signOut,
        getIdToken,
        consumeQuota,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
