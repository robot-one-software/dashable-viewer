// Viewer stub for 'firebase/database'. See ./_inert.ts.
//
// The viewer's `@/lib/firebase` exports `rtdb` as `undefined`, and both callers
// in the panel's module graph guard on it — `if (rtdb)` in connectivityStore,
// `if (!currentUser || !rtdb)` in haConnectionStore's global-devices branch —
// so none of these was reachable even before the SDK was unbundled.
import { failDatabaseCall, sentinel } from './_inert';

export const ref = failDatabaseCall('ref');
export const update = failDatabaseCall('update');
export const remove = failDatabaseCall('remove');
export const onValue = failDatabaseCall('onValue');
export const onDisconnect = failDatabaseCall('onDisconnect');
export const query = failDatabaseCall('query');
export const goOffline = failDatabaseCall('goOffline');
export const goOnline = failDatabaseCall('goOnline');
export const getDatabase = failDatabaseCall('getDatabase');

// Pure factories.
export const serverTimestamp = sentinel('rtdbServerTimestamp');
export const orderByChild = sentinel('orderByChild');
export const startAt = sentinel('startAt');
