// Viewer stub for 'firebase/analytics'. See ./_inert.ts. Not in the panel's
// module graph today; aliased so it cannot quietly re-enter it.
//
// `isSupported()` is the gate callers check before touching analytics at all,
// and it resolves rather than throwing in the real SDK — so it resolves false
// here, keeping those callers on the branch they already took (the viewer's
// `analytics` export has always been `undefined`).
import { failUnbundled } from './_inert';

export const isSupported = (): Promise<boolean> => Promise.resolve(false);
export const getAnalytics = failUnbundled('analytics', 'getAnalytics');
