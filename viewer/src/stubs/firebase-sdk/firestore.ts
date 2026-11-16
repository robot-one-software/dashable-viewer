// Viewer stub for 'firebase/firestore'. See ./_inert.ts for why this exists
// and for the measured behaviour contract each helper reproduces.
import { failInstanceCall, failRefConsumer, failRefFactory, sentinel } from './_inert';

export type DocumentData = Record<string, unknown>;

// Reference factories: reached in the viewer, and they threw.
export const doc = failRefFactory('doc');
export const collection = failRefFactory('collection');

// Instance-level calls: reached in the viewer (connectivityStore), and threw.
export const disableNetwork = failInstanceCall('disableNetwork');
export const enableNetwork = failInstanceCall('enableNetwork');
export const terminate = failInstanceCall('terminate');
export const clearIndexedDbPersistence = failInstanceCall('clearIndexedDbPersistence');
export const getFirestore = failInstanceCall('getFirestore');
export const initializeFirestore = failInstanceCall('initializeFirestore');

// Reference consumers: unreachable, because the reference factory above
// throws first. Same shape the SDK produced on the aborted chain.
export const getDoc = failRefConsumer('getDoc');
export const getDocFromServer = failRefConsumer('getDocFromServer');
export const getDocs = failRefConsumer('getDocs');
export const setDoc = failRefConsumer('setDoc');
export const addDoc = failRefConsumer('addDoc');
export const updateDoc = failRefConsumer('updateDoc');
export const deleteDoc = failRefConsumer('deleteDoc');
// Typed so the listener callbacks at the call sites keep their parameter types.
export const onSnapshot: (ref: any, next: (snapshot: any) => void, error?: (error: any) => void) => () => void =
  failRefConsumer('onSnapshot');
export const query = failRefConsumer('query');
export const runTransaction = failRefConsumer('runTransaction');
export const writeBatch = failRefConsumer('writeBatch');

// Pure factories: these returned a value without touching the instance.
export const serverTimestamp = sentinel('serverTimestamp');
export const increment = sentinel('increment');
export const documentId = sentinel('documentId');
export const where = sentinel('where');
export const orderBy = sentinel('orderBy');
export const limit = sentinel('limit');
export const persistentLocalCache = sentinel('persistentLocalCache');
export const persistentMultipleTabManager = sentinel('persistentMultipleTabManager');

/** Pure value class in the real SDK; kept functional for the same reason. */
export class Timestamp {
  constructor(readonly seconds: number, readonly nanoseconds: number) {}
  static now(): Timestamp { return Timestamp.fromMillis(Date.now()); }
  static fromDate(date: Date): Timestamp { return Timestamp.fromMillis(date.getTime()); }
  static fromMillis(ms: number): Timestamp {
    return new Timestamp(Math.floor(ms / 1000), (ms % 1000) * 1e6);
  }
  toDate(): Date { return new Date(this.toMillis()); }
  toMillis(): number { return this.seconds * 1000 + Math.round(this.nanoseconds / 1e6); }
  isEqual(other: Timestamp): boolean {
    return this.seconds === other.seconds && this.nanoseconds === other.nanoseconds;
  }
  valueOf(): string { return String(this.toMillis()); }
}
