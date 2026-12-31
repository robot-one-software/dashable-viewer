
import { create } from 'zustand';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import type { AppRestrictions, SystemSettings } from '@/types/invites';
import { PUBLIC_SETTINGS_DOC_PATH as SYSTEM_SETTINGS_DOC_PATH } from '@/lib/systemSettings';


const DEFAULT_LIMITS = {
  dashboardCountLimit: 1,
  widgetCountLimit: 100,
  geminiTtsEnabled: false,
};

interface AppConfigState {
  appRestrictions: AppRestrictions | null;
  userLimits: Record<string, number | boolean>;
  brandingLogoUrl: string | null;
  brandingFooterText: string | null;
  defaultTtsProvider: 'browser' | 'gemini';
  isLoading: boolean;
  loadConfig: (userRole: string | null, isAdmin: boolean) => Promise<void>;
}

const computeUserLimits = (restrictions: AppRestrictions | null, role: string | null, isAdmin: boolean): Record<string, number | boolean> => {
  // Always use lowercase for role lookup to ensure case-insensitivity
  const effectiveRole = (isAdmin ? 'admin' : (role || 'free')).toLowerCase();

  if (!restrictions) {
    return isAdmin ? { dashboardCountLimit: 999, widgetCountLimit: 9999, geminiTtsEnabled: true } : DEFAULT_LIMITS;
  }

  const limits: Record<string, number | boolean> = {};
  for (const key in restrictions) {
    const restrictionConf = restrictions[key as keyof AppRestrictions];
    if (restrictionConf) {
      // Find a case-insensitive key for the user's role
      const roleKey = Object.keys(restrictionConf).find(k => k.toLowerCase() === effectiveRole);
      
      let finalValue;
      if (roleKey !== undefined) {
          finalValue = restrictionConf[roleKey];
      } else {
          // If specific role not found, check for 'free' role as a fallback
          const freeRoleKey = Object.keys(restrictionConf).find(k => k.toLowerCase() === 'free');
          finalValue = freeRoleKey !== undefined ? restrictionConf[freeRoleKey] : undefined;
      }
      
      // If still no value, use the ultimate default for that key
      if (finalValue === undefined) {
          finalValue = DEFAULT_LIMITS[key as keyof typeof DEFAULT_LIMITS] ?? false;
      }
      
      limits[key] = finalValue;
    }
  }

  // Ensure all default keys are present, especially if restrictions from DB are incomplete.
  return { ...DEFAULT_LIMITS, ...limits };
};

export const useAppConfigStore = create<AppConfigState>((set) => ({
  appRestrictions: null,
  userLimits: DEFAULT_LIMITS,
  brandingLogoUrl: null,
  brandingFooterText: null,
  defaultTtsProvider: 'browser',
  isLoading: true,
  loadConfig: async (userRole, isAdmin) => {
    set({ isLoading: true });
    try {
      const settingsDocRef = doc(db, SYSTEM_SETTINGS_DOC_PATH);
      const docSnap = await getDoc(settingsDocRef);
      let restrictions: AppRestrictions | null = null;
      let brandingLogoUrl: string | null = null;
      let brandingFooterText: string | null = null;
      let defaultTtsProvider: 'browser' | 'gemini' = 'browser';
      
      if (docSnap.exists()) {
        const settings = docSnap.data() as SystemSettings;
        restrictions = settings?.restrictions || null;
        brandingLogoUrl = settings?.brandingLogoUrl || null;
        brandingFooterText = settings?.brandingFooterText || null;
        defaultTtsProvider = settings?.defaultTtsProvider || 'browser';
      }

      const userLimits = computeUserLimits(restrictions, userRole, isAdmin);
      set({
        appRestrictions: restrictions,
        userLimits,
        brandingLogoUrl,
        brandingFooterText,
        defaultTtsProvider,
        isLoading: false
      });
    } catch (error) {
      console.error("Error loading app config:", error);
      set({
        isLoading: false,
        appRestrictions: null,
        userLimits: DEFAULT_LIMITS,
        brandingLogoUrl: null,
        brandingFooterText: null,
        defaultTtsProvider: 'browser',
      });
    }
  },
}));
