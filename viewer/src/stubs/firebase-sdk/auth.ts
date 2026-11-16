// Viewer stub for 'firebase/auth'. See ./_inert.ts.
//
// Nothing in the panel's module graph imports this today — `@/lib/firebase`
// and `@/contexts/AuthContext` are both already stubbed upstream of the SDK —
// but it is aliased so a future store importing the SDK directly cannot
// silently drag the whole of Firebase Auth back into the bundle. The inert
// `auth` object the viewer hands out carries its own no-op
// `onAuthStateChanged`/`onIdTokenChanged` listeners; this is the functional API
// beside it.
import { failUnbundled } from './_inert';

const f = (api: string) => failUnbundled('auth', api);

export const getAuth = f('getAuth');
export const onAuthStateChanged = f('onAuthStateChanged');
export const setPersistence = f('setPersistence');
export const signOut = f('signOut');
export const signInWithPopup = f('signInWithPopup');
export const signInWithCustomToken = f('signInWithCustomToken');
export const signInWithEmailAndPassword = f('signInWithEmailAndPassword');
export const createUserWithEmailAndPassword = f('createUserWithEmailAndPassword');
export const sendPasswordResetEmail = f('sendPasswordResetEmail');

/** Opaque persistence token in the real SDK; only ever passed back in. */
export const browserLocalPersistence = { type: 'LOCAL', __dashableInertFirebase__: 'browserLocalPersistence' };

export class GoogleAuthProvider {
  static readonly PROVIDER_ID = 'google.com';
  readonly providerId = 'google.com';
  addScope(_scope: string): this { return this; }
  setCustomParameters(_params: Record<string, string>): this { return this; }
}
