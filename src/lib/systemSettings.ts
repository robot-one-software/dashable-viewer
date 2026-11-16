// Document layout for the `systemSettings` collection.
//
// The collection is split across two documents because the signup page has to
// read `invitesRequired` before the visitor has authenticated. That forces one
// document to be world-readable, so nothing sensitive may live in it:
//
//   systemSettings/settings  — PUBLIC. Anyone on the internet can read this.
//   systemSettings/private   — Admins (client) and the Admin SDK (server) only.
//
// firestore.rules enforces both halves: it keeps `settings` readable by all,
// and it *rejects* any admin write that would put one of PRIVATE_SETTINGS_FIELDS
// back into `settings`. Add a new credential-bearing field here and to the
// matching list in firestore.rules at the same time.

export const SYSTEM_SETTINGS_COLLECTION = 'systemSettings';

export const PUBLIC_SETTINGS_DOC_ID = 'settings';
export const PRIVATE_SETTINGS_DOC_ID = 'private';

export const PUBLIC_SETTINGS_DOC_PATH = `${SYSTEM_SETTINGS_COLLECTION}/${PUBLIC_SETTINGS_DOC_ID}`;
export const PRIVATE_SETTINGS_DOC_PATH = `${SYSTEM_SETTINGS_COLLECTION}/${PRIVATE_SETTINGS_DOC_ID}`;

/**
 * Fields that must never appear in the world-readable `settings` document.
 *
 * The support API block is an outbound credential for the helpdesk at
 * supportApiUrl. The email templates are included because they are authored by
 * admins and have historically carried live coupon codes in their body — they
 * are operator content, not public config. `supportNotifyEmail` is not a
 * secret, but publishing a support inbox in a world-readable document is just
 * handing it to harvesters.
 */
export const PRIVATE_SETTINGS_FIELDS = [
  'supportApiUrl',
  'supportApiKey',
  'supportApiContentType',
  'supportApiOrgId',
  'supportApiTeamId',
  'supportNotifyEmail',
  'supportNotifyCc',
  'emailTemplate_waitlistInvite',
  'emailTemplate_waitlistConfirmation',
] as const;
