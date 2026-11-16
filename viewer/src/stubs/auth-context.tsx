'use client';

// Viewer stub for '@/contexts/AuthContext'. There is no Dashable account in
// the HA panel — widgets only touch useAuth() via useHomeAssistant (for the
// uid sync effect), which the hass adapter neutralizes. A stable fake uid
// keeps that effect from ever firing.

import React, { createContext, useContext } from 'react';

const VIEWER_USER = { uid: 'ha-viewer', email: null, displayName: 'HA Viewer', photoURL: null } as any;

const stubValue: any = {
  currentUser: VIEWER_USER,
  isAdmin: false,
  stripeRole: null,
  debugModeEnabled: false,
  loadingAuth: false,
  authError: null,
  setAuthError: () => {},
  signInWithGoogle: async () => null,
  signUpWithEmailPassword: async () => null,
  signInWithEmailPassword: async () => null,
  resetPassword: async () => false,
  signOutUser: async () => {},
  setLoadingAuthGlobal: () => {},
  systemSettings: null,
  onboardingCompleted: true,
  markOnboardingCompleted: async () => {},
};

const AuthContext = createContext<any>(stubValue);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  return <AuthContext.Provider value={stubValue}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
