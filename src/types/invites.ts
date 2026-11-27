
'use client';

import type { Timestamp } from 'firebase/firestore';
import { serverTimestamp } from 'firebase/firestore';

export interface InviteCode {
  id: string; // Document ID in Firestore
  code: string; // The actual invite code string
  maxUses: number; // Maximum number of times this code can be used
  currentUses: number; // How many times this code has been used
  expiresAt: Timestamp | null; // Null if it never expires
  createdAt: Timestamp;
  createdBy: string; // UID of the admin who created it
  notes?: string; // Optional notes for the admin
}

export interface RestrictionConfig {
  [role: string]: number | boolean;
}

export interface AppRestrictions {
  dashboardCountLimit?: RestrictionConfig;
  widgetCountLimit?: RestrictionConfig;
  geminiTtsEnabled?: RestrictionConfig;
  /**
   * Paid AI features, per plan role (POT-3180). Boolean switches; with no entry
   * for a role, AI_TIER_ROLE in src/lib/aiEntitlement.ts decides, so the tier
   * gate is the default rather than something an admin has to configure.
   */
  aiBuilderEnabled?: RestrictionConfig;
  aiWeatherNoteEnabled?: RestrictionConfig;
  /** Monthly AI call budget per role, counted off the aiUsage counters. */
  aiMonthlyCallLimit?: RestrictionConfig;
  [restrictionKey: string]: RestrictionConfig | undefined;
}

/**
 * Global AI controls — not per-role, so they sit beside `restrictions` rather
 * than inside it. Absent means DEFAULT_AI_CONTROLS in
 * src/lib/aiEntitlement.ts, which are real caps: a deployment that has never
 * written this document is capped, not unlimited.
 */
export interface AiControlsSettings {
  /** Panic switch. `true` refuses every AI call for every account. */
  killSwitch?: boolean;
  globalMonthlyCallCap?: number;
  globalMonthlyCostCapUsd?: number;
  noteDailyPerDashboardCap?: number;
  noteCacheTtlMinutes?: number;
}

export interface BillingPageFeature {
  text: string;
  included: boolean;
}

export interface BillingPlanMetadata {
  description: string;
  features: BillingPageFeature[];
}

/**
 * Contents of `systemSettings/settings`, which is readable by anyone on the
 * internet (the signup page reads `invitesRequired` before the visitor has
 * authenticated). Credentials belong in {@link SystemPrivateSettings} — see
 * `src/lib/systemSettings.ts`.
 */
export interface SystemSettings {
  invitesRequired: boolean;
  googleAuthEnabled?: boolean;
  restrictions?: AppRestrictions;
  aiControls?: AiControlsSettings;
  billingPageMetadata?: {
    [role: string]: BillingPlanMetadata;
  };
  brandingLogoUrl?: string;
  brandingFooterText?: string;
  defaultTtsProvider?: 'browser' | 'gemini';
  createdAt?: Timestamp | ReturnType<typeof serverTimestamp>;
  lastModifiedAt?: Timestamp | ReturnType<typeof serverTimestamp>;
}

/**
 * Contents of `systemSettings/private`, readable only by admins and by the
 * Admin SDK on the server.
 */
export interface SystemPrivateSettings {
  // Outbound credential for the external helpdesk.
  //
  // DEAD as of POT-1117 phase 1: nothing in Dashable calls TinyBytes any more.
  // Kept here only so an unmigrated project still reads without a type error.
  // Deleted — field and credential both — in the phase 4 retirement PR.
  supportApiUrl?: string;
  supportApiKey?: string;
  supportApiContentType?: string;
  supportApiOrgId?: string;
  supportApiTeamId?: string;

  /**
   * Where "new support ticket" notifications are sent (POT-1117). Not a secret,
   * but it lives here rather than in the world-readable `settings` document
   * because there is no reason to publish an inbox for harvesting.
   *
   * This is the role mailbox, deliberately not a personal address: whoever
   * answers a ticket replies from whatever mailbox received it, so the `to`
   * address is what a customer ends up seeing.
   */
  supportNotifyEmail?: string;

  /**
   * Optional Cc on those notifications — Bill's own address, so a ticket nudges
   * him personally without the company's support mail being addressed to him.
   */
  supportNotifyCc?: string;

  // Admin-authored HTML. Has historically embedded live coupon codes.
  emailTemplate_waitlistInvite?: string;
  emailTemplate_waitlistConfirmation?: string;

  lastModifiedAt?: Timestamp | ReturnType<typeof serverTimestamp>;

  /**
   * Stamped by `firebase-admin-scripts/migrate-private-system-settings.js`.
   * Once present, server reads stop consulting the old public document.
   */
  migratedAt?: Timestamp | ReturnType<typeof serverTimestamp>;
}

export interface WaitlistEntry {
  email: string;
  requestedAt: Timestamp;
  notifiedAt?: Timestamp | null;
  inviteCodeId?: string;
  inviteCode?: string;
}

export interface SystemMessage {
  id: string; // Firestore document ID
  title: string;
  content: string;
  severity: 'info' | 'warning' | 'critical';
  startDate: Timestamp;
  endDate: Timestamp;
  createdAt: Timestamp;
  lastUpdatedAt: Timestamp;
  createdBy: string; // Admin UID
}
