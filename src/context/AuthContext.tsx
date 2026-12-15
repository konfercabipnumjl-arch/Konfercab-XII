import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  User,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  inMemoryPersistence,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  OperationType,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  writeAuditLog,
} from '../lib/firebase';
import { TingkatKepengurusan, UserProfile, UserRole } from '../types';

export interface AuthFormIntent {
  role: UserRole;
  tingkatKepengurusan: TingkatKepengurusan;
  wilayah: string;
  username?: string;
  phone?: string;
}

interface AuthContextValue {
  firebaseUser: User | null;
  profile: UserProfile | null;
  authReady: boolean;
  loadingAction: boolean;
  needsEmailVerification: boolean;
  activeViewRole: UserRole;
  setActiveViewRole: (role: UserRole) => void;
  signInWithGoogle: (intent?: AuthFormIntent) => Promise<UserProfile>;
  signInWithCredentials: (
    emailOrUsername: string,
    password: string
  ) => Promise<'verified' | 'needs_verification'>;
  registerWithCredentials: (params: {
    email: string;
    password: string;
    displayName: string;
    username: string;
    role: UserRole;
    tingkatKepengurusan: TingkatKepengurusan;
    wilayah: string;
    phone?: string;
  }) => Promise<'needs_verification'>;
  checkEmailVerification: () => Promise<boolean>;
  resendVerificationEmail: () => Promise<void>;
  sendResetPassword: (email: string) => Promise<void>;
  refreshProfile: () => Promise<void>;
  updateOwnProfile: (patch: Partial<Pick<UserProfile, 'displayName' | 'username' | 'tingkatKepengurusan' | 'wilayah' | 'organizationName' | 'phone'>>) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function sanitizeRoleForSelfSignup(role: UserRole, email: string | null): UserRole {
  if (email === BOOTSTRAPPED_ADMIN_EMAIL) return 'super_admin';
  if (role === 'super_admin' || role === 'panitia') {
    return 'pac';
  }
  return role;
}

function sanitizeIdPart(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'user';
}

function isStorageTimeoutAuthError(err: unknown): boolean {
  const code = (err as { code?: string })?.code;
  const msg = err instanceof Error ? err.message : String(err || '');
  return (
    code === 'auth/internal-error' ||
    msg.includes('DB_TIMEOUT') ||
    msg.includes('auth/internal-error')
  );
}

async function withAuthStorageFallback<T>(op: () => Promise<T>): Promise<T> {
  try {
    return await op();
  } catch (err) {
    if (!isStorageTimeoutAuthError(err)) {
      throw err;
    }
    try {
      await setPersistence(auth, browserSessionPersistence);
    } catch {
      await setPersistence(auth, inMemoryPersistence).catch(() => {});
    }
    return op();
  }
}

function mapFriendlyAuthError(err: unknown): Error {
  const code = (err as { code?: string })?.code;
  if (code === 'auth/operation-not-allowed') {
    return new Error(
      'Penyedia login ini belum diaktifkan di Firebase Console > Authentication > Sign-in method.'
    );
  }
  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    return new Error('Email atau kata sandi tidak cocok. Periksa kembali kredensial Anda.');
  }
  if (code === 'auth/invalid-email') {
    return new Error('Format alamat email tidak valid.');
  }
  if (code === 'auth/email-already-in-use') {
    return new Error(
      'Alamat email ini sudah terdaftar. Silakan pindah ke menu Masuk menggunakan kata sandi Anda.'
    );
  }
  if (code === 'auth/weak-password') {
    return new Error('Kata sandi terlalu lemah. Gunakan minimal 6 karakter.');
  }
  if (code === 'auth/unauthorized-domain') {
    return new Error(
      'Domain situs ini belum terdaftar di Firebase Console > Authentication > Settings > Authorized domains.'
    );
  }
  if (code === 'auth/popup-blocked') {
    return new Error('Popup login Google diblokir oleh browser. Izinkan popup lalu coba lagi.');
  }
  if (code === 'auth/popup-closed-by-user') {
    return new Error('Jendela login Google ditutup sebelum proses selesai.');
  }
  if (code === 'auth/network-request-failed') {
    return new Error('Koneksi jaringan ke server autentikasi terganggu. Periksa internet Anda.');
  }
  if (code === 'auth/too-many-requests') {
    return new Error('Terlalu banyak percobaan. Tunggu beberapa saat lalu coba lagi.');
  }
  if (isStorageTimeoutAuthError(err)) {
    return new Error(
      'Penyimpanan sesi browser mengalami timeout. Muat ulang halaman atau nonaktifkan mode blokir penyimpanan lalu coba lagi.'
    );
  }
  return err instanceof Error ? err : new Error('Gagal memproses autentikasi.');
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [loadingAction, setLoadingAction] = useState(false);
  const [activeViewRole, setActiveViewRole] = useState<UserRole>('delegasi');

  const fetchOrCreateProfile = useCallback(
    async (user: User, intent?: AuthFormIntent): Promise<UserProfile> => {
      const userRef = doc(db, 'users', user.uid);
      let snap;
      try {
        snap = await getDoc(userRef);
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `users/${user.uid}`);
      }

      if (snap.exists()) {
        const existingData = snap.data() as UserProfile;
        setProfile(existingData);
        setActiveViewRole(existingData.role);
        return existingData;
      }

      const email = user.email || '';
      const isBootAdmin = email === BOOTSTRAPPED_ADMIN_EMAIL && user.emailVerified;
      const resolvedRole: UserRole = isBootAdmin
        ? 'super_admin'
        : sanitizeRoleForSelfSignup(intent?.role || 'pac', email);

      const resolvedTingkat: TingkatKepengurusan = isBootAdmin
        ? 'PC'
        : intent?.tingkatKepengurusan ||
          (resolvedRole === 'pk'
            ? 'PK'
            : resolvedRole === 'pr'
              ? 'PR'
              : resolvedRole === 'delegasi'
                ? 'Delegasi'
                : 'PAC');

      const resolvedWilayah = isBootAdmin
        ? 'PC IPNU Kabupaten Majalengka'
        : (intent?.wilayah || 'PAC IPNU Kec. Majalengka').slice(0, 120);

      const fallbackUsername =
        intent?.username?.trim() ||
        sanitizeIdPart((email.split('@')[0] || user.displayName || 'kader').toLowerCase());

      const newProfile: UserProfile = {
        uid: user.uid,
        email: email.slice(0, 200),
        displayName: (user.displayName || fallbackUsername || 'Kader IPNU').slice(0, 120),
        username: fallbackUsername.slice(0, 64),
        role: resolvedRole,
        tingkatKepengurusan: resolvedTingkat,
        wilayah: resolvedWilayah,
        organizationId: sanitizeIdPart(`org_${user.uid.slice(0, 12)}`),
        organizationName: resolvedWilayah.slice(0, 160),
        phone: (intent?.phone || '').slice(0, 32),
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      try {
        await setDoc(userRef, newProfile);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}`);
      }

      await writeAuditLog({
        actorUid: user.uid,
        actorEmail: email,
        actorName: newProfile.displayName,
        actorRole: resolvedRole,
        action: 'REGISTRASI_AKUN',
        targetCollection: 'users',
        targetId: user.uid,
        details: `Akun baru terdaftar dengan peran ${resolvedRole} (${resolvedWilayah}).`,
      });

      setProfile(newProfile);
      setActiveViewRole(newProfile.role);
      return newProfile;
    },
    []
  );

  const getStoredPendingIntent = (uid: string): AuthFormIntent | undefined => {
    try {
      const raw = localStorage.getItem(`sik_pending_profile_${uid}`);
      if (!raw) return undefined;
      return JSON.parse(raw) as AuthFormIntent;
    } catch {
      return undefined;
    }
  };

  const clearStoredPendingIntent = (uid: string) => {
    try {
      localStorage.removeItem(`sik_pending_profile_${uid}`);
    } catch {
      // ignore storage errors
    }
  };

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        try {
          if (!user.emailVerified) {
            setProfile(null);
          } else {
            const userRef = doc(db, 'users', user.uid);
            const snap = await getDoc(userRef);
            if (snap.exists()) {
              const p = snap.data() as UserProfile;
              setProfile(p);
              setActiveViewRole(p.role);
              clearStoredPendingIntent(user.uid);
            } else {
              const pendingIntent = getStoredPendingIntent(user.uid);
              await fetchOrCreateProfile(user, pendingIntent);
              clearStoredPendingIntent(user.uid);
            }
          }
        } catch (err) {
          console.error('Gagal memuat profil pengguna:', err);
        }
      } else {
        setProfile(null);
      }
      setAuthReady(true);
    });
    return unsub;
  }, [fetchOrCreateProfile]);

  const signInWithGoogle = useCallback(
    async (intent?: AuthFormIntent): Promise<UserProfile> => {
      setLoadingAction(true);
      try {
        const res = await withAuthStorageFallback(() => signInWithPopup(auth, googleProvider));
        const userProfile = await fetchOrCreateProfile(res.user, intent);
        await writeAuditLog({
          actorUid: res.user.uid,
          actorEmail: res.user.email || '',
          actorName: userProfile.displayName,
          actorRole: userProfile.role,
          action: 'LOGIN_GOOGLE',
          targetCollection: 'users',
          targetId: res.user.uid,
          details: `Masuk ke SIK Konfercab XII melalui Google SSO.`,
        });
        return userProfile;
      } catch (err: unknown) {
        throw mapFriendlyAuthError(err);
      } finally {
        setLoadingAction(false);
      }
    },
    [fetchOrCreateProfile]
  );

  const signInWithCredentials = useCallback(
    async (
      emailOrUsername: string,
      password: string
    ): Promise<'verified' | 'needs_verification'> => {
      setLoadingAction(true);
      try {
        const trimmed = emailOrUsername.trim();
        if (!trimmed.includes('@')) {
          throw new Error('Silakan masukkan alamat Email terdaftar pada kolom Username / Email.');
        }
        const cred = await withAuthStorageFallback(() =>
          signInWithEmailAndPassword(auth, trimmed, password)
        );
        if (!cred.user.emailVerified) {
          return 'needs_verification';
        }
        const pendingIntent = getStoredPendingIntent(cred.user.uid);
        await fetchOrCreateProfile(cred.user, pendingIntent);
        clearStoredPendingIntent(cred.user.uid);
        return 'verified';
      } catch (err: unknown) {
        throw mapFriendlyAuthError(err);
      } finally {
        setLoadingAction(false);
      }
    },
    [fetchOrCreateProfile]
  );

  const registerWithCredentials = useCallback(
    async (params: {
      email: string;
      password: string;
      displayName: string;
      username: string;
      role: UserRole;
      tingkatKepengurusan: TingkatKepengurusan;
      wilayah: string;
      phone?: string;
    }): Promise<'needs_verification'> => {
      setLoadingAction(true);
      try {
        const cred = await withAuthStorageFallback(() =>
          createUserWithEmailAndPassword(auth, params.email.trim(), params.password)
        );
        await updateProfile(cred.user, { displayName: params.displayName.trim() });

        try {
          localStorage.setItem(
            `sik_pending_profile_${cred.user.uid}`,
            JSON.stringify({
              role: params.role,
              tingkatKepengurusan: params.tingkatKepengurusan,
              wilayah: params.wilayah,
              username: params.username,
              phone: params.phone,
            } satisfies AuthFormIntent)
          );
        } catch {
          // ignore storage errors
        }

        await sendEmailVerification(cred.user);
        return 'needs_verification';
      } catch (err: unknown) {
        throw mapFriendlyAuthError(err);
      } finally {
        setLoadingAction(false);
      }
    },
    []
  );

  const checkEmailVerification = useCallback(async (): Promise<boolean> => {
    if (!auth.currentUser) return false;
    setLoadingAction(true);
    try {
      await auth.currentUser.reload();
      await auth.currentUser.getIdToken(true);
      const refreshedUser = auth.currentUser;
      setFirebaseUser(refreshedUser);
      if (refreshedUser.emailVerified) {
        const pendingIntent = getStoredPendingIntent(refreshedUser.uid);
        await fetchOrCreateProfile(refreshedUser, pendingIntent);
        clearStoredPendingIntent(refreshedUser.uid);
        return true;
      }
      return false;
    } catch (err) {
      console.warn('Gagal memeriksa status verifikasi email:', err);
      return false;
    } finally {
      setLoadingAction(false);
    }
  }, [fetchOrCreateProfile]);

  const resendVerificationEmail = useCallback(async (): Promise<void> => {
    if (!auth.currentUser) return;
    setLoadingAction(true);
    try {
      await auth.currentUser.reload();
      if (auth.currentUser.emailVerified) {
        await auth.currentUser.getIdToken(true);
        const pendingIntent = getStoredPendingIntent(auth.currentUser.uid);
        await fetchOrCreateProfile(auth.currentUser, pendingIntent);
        clearStoredPendingIntent(auth.currentUser.uid);
        return;
      }
      await sendEmailVerification(auth.currentUser);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/too-many-requests') {
        throw new Error(
          'Terlalu banyak permintaan pengiriman email. Tunggu 1–2 menit lalu periksa email terbaru Anda.'
        );
      }
      throw err;
    } finally {
      setLoadingAction(false);
    }
  }, [fetchOrCreateProfile]);

  const sendResetPassword = useCallback(async (email: string): Promise<void> => {
    setLoadingAction(true);
    try {
      await sendPasswordResetEmail(auth, email.trim());
    } finally {
      setLoadingAction(false);
    }
  }, []);

  const refreshProfile = useCallback(async (): Promise<void> => {
    if (!auth.currentUser) return;
    try {
      const snap = await getDoc(doc(db, 'users', auth.currentUser.uid));
      if (snap.exists()) {
        const p = snap.data() as UserProfile;
        setProfile(p);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `users/${auth.currentUser.uid}`);
    }
  }, []);

  const updateOwnProfile = useCallback(
    async (
      patch: Partial<
        Pick<
          UserProfile,
          'displayName' | 'username' | 'tingkatKepengurusan' | 'wilayah' | 'organizationName' | 'phone'
        >
      >
    ): Promise<void> => {
      if (!auth.currentUser || !profile) return;
      const uid = auth.currentUser.uid;
      try {
        await updateDoc(doc(db, 'users', uid), {
          ...patch,
          updatedAt: serverTimestamp(),
        });
        await refreshProfile();
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
      }
    },
    [profile, refreshProfile]
  );

  const logout = useCallback(async (): Promise<void> => {
    setLoadingAction(true);
    try {
      await signOut(auth);
      setProfile(null);
    } finally {
      setLoadingAction(false);
    }
  }, []);

  const needsEmailVerification = Boolean(firebaseUser && !firebaseUser.emailVerified);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        authReady,
        loadingAction,
        needsEmailVerification,
        activeViewRole,
        setActiveViewRole,
        signInWithGoogle,
        signInWithCredentials,
        registerWithCredentials,
        checkEmailVerification,
        resendVerificationEmail,
        sendResetPassword,
        refreshProfile,
        updateOwnProfile,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth harus digunakan di dalam AuthProvider');
  }
  return ctx;
}
