// Viewer stub for 'firebase/app'. See ./_inert.ts. Not in the panel's module
// graph today; aliased so it cannot quietly re-enter it.
//
// `getApps()` is pure in the real SDK and returns [] when nothing has been
// initialised, which is exactly the panel's situation — so it returns [] here
// rather than throwing, and the common `getApps().length ? getApp() :
// initializeApp(cfg)` idiom keeps taking the branch it always took.
import { failUnbundled } from './_inert';

export const getApps = (): unknown[] => [];
export const getApp = failUnbundled('app', 'getApp');
export const initializeApp = failUnbundled('app', 'initializeApp');
