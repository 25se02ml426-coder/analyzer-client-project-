import React, { createContext, useContext, useState } from 'react';
import { updateUserProfileSettings } from '../lib/firestoreService';
import { ensureLocalUserProfile, GUEST_WORKSPACE_UID } from '../lib/localWorkspaceStore';
import type { UserProfile } from '../types/project';

export interface WorkspaceUser {
  uid: string;
  displayName: string;
  email: string;
  isGuest: boolean;
}

interface AuthContextValue {
  user: WorkspaceUser;
  profile: UserProfile;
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

function createInitialWorkspace(): { user: WorkspaceUser; profile: UserProfile } {
  const loadedProfile = ensureLocalUserProfile(
    GUEST_WORKSPACE_UID,
    'Freelancer',
    'Instant Workspace'
  );
  return {
    profile: loadedProfile,
    user: {
      uid: GUEST_WORKSPACE_UID,
      displayName: loadedProfile.displayName || 'Freelancer',
      email: loadedProfile.email || 'Instant Workspace',
      isGuest: true,
    },
  };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [workspace, setWorkspace] = useState(createInitialWorkspace);

  const loginWithGoogle = async () => {
    setWorkspace(createInitialWorkspace());
  };

  const logout = async () => {
    setWorkspace(createInitialWorkspace());
  };

  const saveProfileSettings = async (updates: {
    displayName: string;
    companyName: string;
    defaultCurrency: string;
    defaultHourlyRate: number;
  }) => {
    await updateUserProfileSettings(workspace.user.uid, updates);
    const nextDisplayName = updates.displayName.trim() || 'Freelancer';
    setWorkspace((prev) => ({
      user: {
        ...prev.user,
        displayName: nextDisplayName,
      },
      profile: {
        ...prev.profile,
        ...updates,
        displayName: nextDisplayName,
        updatedAt: new Date().toISOString(),
      },
    }));
  };

  return (
    <AuthContext.Provider
      value={{
        user: workspace.user,
        profile: workspace.profile,
        authReady: true,
        signingIn: false,
        authError: null,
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
