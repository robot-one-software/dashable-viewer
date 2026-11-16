// Viewer stub for '@/lib/firebase'. The HA panel viewer has NO Dashable/
// Firebase connectivity by design — dashboards come from local JSON and
// entity data comes from the hass object. Store modules import these symbols
// at module scope but only USE them in actions the viewer never invokes; any
// stray call fails fast inside the caller's existing try/catch.
//
// The exports carry the SDK's own types (type-only imports, erased at build;
// the SDK modules themselves are aliased to ./firebase-sdk/* by
// viewer/vite.config.ts) so the stores typecheck here exactly as in the app.
import type { FirebaseApp } from 'firebase/app';
import type { Auth } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import type { FirebaseStorage } from 'firebase/storage';
import type { Database } from 'firebase/database';
import type { Analytics } from 'firebase/analytics';

const inert = new Proxy({}, {
  get(_t, prop) {
    if (prop === 'currentUser') return null; // auth.currentUser checks
    return undefined;
  },
});

export const app = inert as unknown as FirebaseApp;
export const db = inert as unknown as Firestore;
// Auth stub: never emits a user (the hass adapter seeds everything), but the
// listener API must exist because stores attach it at module init.
export const auth = {
  currentUser: null,
  onAuthStateChanged: (_cb: unknown) => () => {},
  onIdTokenChanged: (_cb: unknown) => () => {},
} as unknown as Auth;
export const storage = inert as unknown as FirebaseStorage;
export const rtdb: Database | undefined = undefined;
export const analytics: Analytics | undefined = undefined;
