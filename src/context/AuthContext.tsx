import React, { createContext, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { auth, signInWithGoogle, signOutUser } from '../lib/firebase';
import { ensureUserProfile, updateUserProfileSettings } from '../lib/firestoreService';
import type { UserProfile } from '../types/project';

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  authReady: boolean;
  signingIn: boolean;
  authError: string | null;
  loginWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  saveProfileSettings: (updates: {
    displayName: string;
    companyName: string;
    defaultCurrency: string;
    defaultHourlyRate: number;
  }) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        try {
          const loaded = await ensureUserProfile(nextUser);
          setProfile(loaded);
          setAuthError(null);
        } catch (err: any) {
          console.error('Failed to ensure user profile:', err);
          setAuthError(err?.message || 'Failed to load profile.');
        }
      } else {
        setProfile(null);
      }
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  const loginWithGoogle = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      const signedInUser = await signInWithGoogle();
      const loaded = await ensureUserProfile(signedInUser);
      setProfile(loaded);
    } catch (err: any) {
      setAuthError(err?.message || 'Sign-in was cancelled or failed.');
      throw err;
    } finally {
      setSigningIn(false);
    }
  };

  const logout = async () => {
    await signOutUser();
    setProfile(null);
  };

  const saveProfileSettings = async (updates: {
    displayName: string;
    companyName: string;
    defaultCurrency: string;
    defaultHourlyRate: number;
  }) => {
    if (!user) throw new Error('Not signed in.');
    await updateUserProfileSettings(user.uid, updates);
    setProfile((prev) =>
      prev
        ? {
            ...prev,
            ...updates,
            updatedAt: new Date().toISOString(),
          }
        : prev
    );
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        authReady,
        signingIn,
        authError,
        loginWithGoogle,
        logout,
        saveProfileSettings,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider.');
  }
  return ctx;
}
