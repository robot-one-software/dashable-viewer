// Shared helpers for the viewer's Firebase SDK stubs.
//
// WHY THESE EXIST. `viewer/vite.config.ts` already aliases `@/lib/firebase` to
// an inert Proxy, but that alias does NOT cover the SDK's own entry points, so
// store modules doing `import { doc, setDoc } from 'firebase/firestore'` (eight
// of them) pulled the whole of Firestore + RTDB into the panel bundle —
// 1,478,211 of 6,047,700 rendered bytes, 24.4% of the shipped 3.08 MB file —
// purely to operate on an object no call could succeed against. Aliasing the
// SDK entry points here removes all of it. See POT-2781.
//
// BEHAVIOUR CONTRACT. These stubs must fail exactly the way the real SDK
// already failed in the viewer, because the call sites in `src/stores` are
// written around that failure: connectivityStore catches and warns,
// mediaPairsStore catches and warns, dashboardStore.copyWidgetsToOtherDashboard
// catches and returns false, while saveWidgetAsTemplate and the
// styleTemplateStore actions let the rejection reach their caller. A stub that
// turned any of those into a silent success — or a caught warning into an
// uncaught throw — would be a regression no bundle metric could show.
//
// So the three shapes below are not invented: each was MEASURED by building
// the viewer twice (real SDK vs these stubs) and running both in Chromium
// against firebase 12.7.0 with the viewer's own inert `db`/`rtdb`. The
// evidence is on POT-2781. The pure sentinel factories (serverTimestamp,
// where, orderBy, increment, …) never touched the instance and returned a
// value rather than throwing, so they still return one.
//
// If you add a name here, measure the real one against the inert instance
// first and match whichever of these shapes it produces. Never guess.

/** Marker on every value these stubs hand back, for debugging in the panel. */
export const INERT = '__dashableInertFirebase__';

// The rest parameters are `any[]`, not `unknown[]`, on purpose: callers pass
// callbacks such as `onSnapshot(ref, (snapshot) => …)`, and against `unknown`
// those parameters would be implicitly `any` and fail a strict typecheck of
// the viewer against these stubs. The real SDK types them; `any` keeps the
// call sites compiling unchanged here. The return type is `any` for the same
// reason: the real SDK returns snapshots and references the callers read
// from, and `never` would make every such read a type error. The helpers
// still throw on every call.

/** The real SDK's argument-validation error, as thrown by doc()/collection(). */
export class InertFirebaseError extends Error {
  readonly code: string;
  constructor(message: string, code: string) {
    super(message);
    this.name = 'FirebaseError';
    this.code = code;
  }
}

/**
 * Reference factories handed the inert `db`.
 * MEASURED: `doc(db, …)` and `collection(db, …)` throw FirebaseError
 * `invalid-argument` with exactly this message.
 */
export const failRefFactory =
  (api: string) =>
  (..._args: any[]): any => {
    throw new InertFirebaseError(
      `Expected first argument to ${api}() to be a CollectionReference, a DocumentReference or FirebaseFirestore`,
      'invalid-argument'
    );
  };

/**
 * Firestore instance-level calls handed the inert `db`.
 * MEASURED: `disableNetwork(db)` / `enableNetwork(db)` throw this TypeError
 * (the SDK reads `.name` off a field the Proxy answers `undefined` for).
 */
export const failInstanceCall =
  (_api: string) =>
  (..._args: any[]): any => {
    throw new TypeError("Cannot read properties of undefined (reading 'name')");
  };

/**
 * Firestore calls that consume a reference. Unreachable in the viewer — the
 * doc()/collection() that would produce the reference throws first — so this
 * is the shape the SDK produced when handed the `undefined` that an aborted
 * reference chain leaves behind. MEASURED for getDoc / setDoc / onSnapshot;
 * the rest of the family funnels through the same `cast()` check.
 */
export const failRefConsumer =
  (_api: string) =>
  (..._args: any[]): any => {
    throw new TypeError("Cannot use 'in' operator to search for '_delegate' in undefined");
  };

/**
 * Realtime Database calls. The viewer's `rtdb` is `undefined` and both callers
 * guard on it (`if (rtdb)` in connectivityStore, `if (!currentUser || !rtdb)`
 * in haConnectionStore), so these are unreachable too.
 * MEASURED for `ref(rtdb, path)` and `goOffline(rtdb)`.
 */
export const failDatabaseCall =
  (_api: string) =>
  (..._args: any[]): any => {
    throw new TypeError("Cannot read properties of undefined (reading '_checkNotDeleted')");
  };

/**
 * For subpaths that are NOT in the panel's module graph at all (auth, storage,
 * app, analytics — their wrappers are stubbed upstream of the SDK), so there
 * was no prior behaviour to reproduce and none was measured. These exist only
 * so a future direct SDK import cannot quietly re-bundle Firebase; they say so
 * plainly rather than imitating a failure nobody observed.
 */
export const failUnbundled =
  (subpath: string, api: string) =>
  (..._args: any[]): any => {
    throw new InertFirebaseError(
      `dashable-viewer: firebase/${subpath} is not bundled into the Home Assistant panel, so ${api}() cannot run here`,
      'unavailable'
    );
  };

/**
 * A pure factory that never touched the instance and so never threw.
 * MEASURED: firestore `serverTimestamp()`, `where()`, `orderBy()` and RTDB
 * `serverTimestamp()` all return an opaque object against the inert `db`.
 */
export const sentinel =
  (kind: string) =>
  (...args: any[]) => ({ [INERT]: kind, args });
