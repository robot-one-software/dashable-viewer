// Viewer stub for 'firebase/storage'. See ./_inert.ts. Not in the panel's
// module graph today; aliased so it cannot quietly re-enter it.
import { failUnbundled } from './_inert';

const f = (api: string) => failUnbundled('storage', api);

export const getStorage = f('getStorage');
export const ref = f('ref');
export const uploadBytes = f('uploadBytes');
export const uploadString = f('uploadString');
export const getDownloadURL = f('getDownloadURL');
