import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { auth, googleProvider } from '../firebase';
import { syncUserProfile } from '../services/firestoreService';

export interface AuthActionResult {
  ok: boolean;
  error?: string;
  info?: string;
  code?: string;
}

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  authLoading: boolean;
  authError: string | null;
  signInWithGoogle: (rememberSession?: boolean) => Promise<AuthActionResult>;
  signInWithEmail: (
    email: string,
    password: string,
    rememberSession?: boolean,
  ) => Promise<AuthActionResult>;
  registerWithEmail: (
    fullName: string,
    email: string,
    password: string,
  ) => Promise<AuthActionResult>;
  sendPasswordReset: (email: string) => Promise<AuthActionResult>;
  resendVerificationEmail: () => Promise<AuthActionResult>;
  refreshUserSession: () => Promise<boolean>;
  logout: () => Promise<void>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function getFirebaseAuthErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err && typeof err.code === 'string') {
    return err.code;
  }
  return '';
}

function mapFirebaseAuthError(err: unknown): string {
  const code = getFirebaseAuthErrorCode(err);
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/user-not-found':
    case 'auth/wrong-password':
      return 'Incorrect email or password. Please check your credentials and try again.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/weak-password':
      return 'Password is too weak. Please use at least 6 characters with a mix of letters and numbers.';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please wait a moment before trying again or reset your password.';
    case 'auth/network-request-failed':
      return 'Network connection error. Please check your internet connection and retry.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Please contact support for assistance.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in popup was closed before finishing.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the sign-in popup. Please allow popups for this site and retry.';
    case 'auth/cancelled-popup-request':
      return 'Another sign-in window is already open. Please finish or close it first.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized for Firebase sign-in. Add it under Firebase Authentication → Settings → Authorized domains.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not yet enabled in the Firebase Console. Enable it under Authentication → Sign-in method, or sign in with Google right now.';
    default: {
      const msg = err instanceof Error ? err.message : 'Authentication failed.';
      return msg.replace(/^Firebase:\s*/i, '').trim() || 'Authentication failed. Please retry.';
    }
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (firebaseUser && firebaseUser.emailVerified) {
        syncUserProfile(firebaseUser).catch((err) => {
          console.error('Failed to sync profile:', err);
        });
      }
    });
    return unsubscribe;
  }, []);

  const applyPersistence = useCallback(async (rememberSession: boolean) => {
    try {
      await setPersistence(
        auth,
        rememberSession ? browserLocalPersistence : browserSessionPersistence,
      );
    } catch (err) {
      // Some strict browser privacy modes reject session switching; continue gracefully.
      console.warn('Could not update Firebase auth persistence:', err);
    }
  }, []);

  const signInWithGoogle = useCallback(
    async (rememberSession = true): Promise<AuthActionResult> => {
      setAuthError(null);
      setAuthLoading(true);
      try {
        await applyPersistence(rememberSession);
        await signInWithPopup(auth, googleProvider);
        return { ok: true };
      } catch (err) {
        const message = mapFirebaseAuthError(err);
        setAuthError(message);
        return { ok: false, error: message, code: getFirebaseAuthErrorCode(err) };
      } finally {
        setAuthLoading(false);
      }
    },
    [applyPersistence],
  );

  const signInWithEmail = useCallback(
    async (
      email: string,
      password: string,
      rememberSession = true,
    ): Promise<AuthActionResult> => {
      setAuthError(null);
      setAuthLoading(true);
      try {
        await applyPersistence(rememberSession);
        await signInWithEmailAndPassword(auth, email.trim(), password);
        return { ok: true };
      } catch (err) {
        const message = mapFirebaseAuthError(err);
        setAuthError(message);
        return { ok: false, error: message, code: getFirebaseAuthErrorCode(err) };
      } finally {
        setAuthLoading(false);
      }
    },
    [applyPersistence],
  );

  const registerWithEmail = useCallback(
    async (
      fullName: string,
      email: string,
      password: string,
    ): Promise<AuthActionResult> => {
      setAuthError(null);
      setAuthLoading(true);
      try {
        await applyPersistence(true);
        const credential = await createUserWithEmailAndPassword(
          auth,
          email.trim(),
          password,
        );
        const cleanName = fullName.trim();
        if (cleanName) {
          await updateProfile(credential.user, { displayName: cleanName });
        }
        let info = 'Account created. Welcome to INSIDEX.';
        try {
          await sendEmailVerification(credential.user);
          info = 'Account created. A verification link has been sent to your email to unlock cloud saving.';
        } catch {
          // Do not block sign-in if email verification rate-limits or fails
        }
        // Trigger local state refresh with updated displayName
        setUser(auth.currentUser);
        return { ok: true, info };
      } catch (err) {
        const message = mapFirebaseAuthError(err);
        setAuthError(message);
        return { ok: false, error: message, code: getFirebaseAuthErrorCode(err) };
      } finally {
        setAuthLoading(false);
      }
    },
    [applyPersistence],
  );

  const sendPasswordReset = useCallback(async (email: string): Promise<AuthActionResult> => {
    setAuthError(null);
    setAuthLoading(true);
    try {
      await sendPasswordResetEmail(auth, email.trim());
      return {
        ok: true,
        info: 'Password reset link sent. Check your inbox (and spam folder) for instructions.',
      };
    } catch (err) {
      const message = mapFirebaseAuthError(err);
      setAuthError(message);
      return { ok: false, error: message, code: getFirebaseAuthErrorCode(err) };
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const resendVerificationEmail = useCallback(async (): Promise<AuthActionResult> => {
    const current = auth.currentUser;
    if (!current) {
      return { ok: false, error: 'You are not signed in.' };
    }
    try {
      await sendEmailVerification(current);
      return {
        ok: true,
        info: `Verification email sent to ${current.email}. Open the link, then click "Refresh status".`,
      };
    } catch (err) {
      return { ok: false, error: mapFirebaseAuthError(err) };
    }
  }, []);

  const refreshUserSession = useCallback(async (): Promise<boolean> => {
    const current = auth.currentUser;
    if (!current) return false;
    try {
      await reload(current);
      await current.getIdToken(true);
      const updated = auth.currentUser;
      setUser(updated);
      if (updated && updated.emailVerified) {
        syncUserProfile(updated).catch((err) => {
          console.error('Failed to sync verified profile:', err);
        });
        return true;
      }
      return false;
    } catch (err) {
      console.error('Failed to reload user session:', err);
      return false;
    }
  }, []);

  const logout = useCallback(async () => {
    setAuthError(null);
    setAuthLoading(true);
    try {
      await signOut(auth);
      setUser(null);
    } catch (err) {
      setAuthError(mapFirebaseAuthError(err));
    } finally {
      setAuthLoading(false);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        authLoading,
        authError,
        signInWithGoogle,
        signInWithEmail,
        registerWithEmail,
        sendPasswordReset,
        resendVerificationEmail,
        refreshUserSession,
        logout,
        clearAuthError: () => setAuthError(null),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
