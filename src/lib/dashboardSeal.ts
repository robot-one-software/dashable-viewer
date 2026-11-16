// "Sealed" dashboard container — deters casual hand-editing of the JSON that
// lives inside a user's Home Assistant, without pretending to be security.
//
// A sealed dashboard is deflate-compressed + base64, tagged with a magic
// prefix and version:  "DSHB1:<base64(deflate-raw(utf8(json)))>"
// It is unopenable in a text editor, breaks loudly if bytes are altered
// (deflate has its own integrity), carries a format version for migration,
// and is ~5–10× smaller than the raw JSON. Anyone determined enough to
// reverse deflate-with-a-header could already read the viewer source — this
// only stops trivial "open it and tweak it" edits.
//
// Uses the Web Streams Compression API, which exists in browsers (evergreen)
// AND Node 18+ — so the same code seals on the Next.js server and unseals in
// the HA panel.

const MAGIC = 'DSHB';
const VERSION = 1;
const PREFIX = `${MAGIC}${VERSION}:`;

const bytesToBase64 = (bytes: Uint8Array): string => {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
};

const base64ToBytes = (b64: string): Uint8Array => {
  if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(b64, 'base64'));
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

const streamThrough = async (transform: TransformStream, bytes: Uint8Array): Promise<Uint8Array> => {
  const writer = transform.writable.getWriter();
  writer.write(bytes);
  writer.close();
  const buf = await new Response(transform.readable).arrayBuffer();
  return new Uint8Array(buf);
};

const deflate = (bytes: Uint8Array) => streamThrough(new CompressionStream('deflate-raw'), bytes);
const inflate = (bytes: Uint8Array) => streamThrough(new DecompressionStream('deflate-raw'), bytes);

export const isSealed = (value: string): boolean => value.startsWith(`${MAGIC}`) && /^DSHB\d+:/.test(value);

/** Seal any JSON-serializable value into the "DSHB1:…" string form. */
export const sealDashboard = async (value: unknown): Promise<string> => {
  const json = JSON.stringify(value);
  const deflated = await deflate(new TextEncoder().encode(json));
  return PREFIX + bytesToBase64(deflated);
};

/**
 * Unseal a "DSHB1:…" string back to its value. Transparently accepts legacy
 * PLAIN JSON (starts with `{`) so existing exports/manual files still load.
 */
export const unsealDashboard = async (sealed: string): Promise<any> => {
  const trimmed = sealed.trimStart();
  if (trimmed.startsWith('{')) return JSON.parse(trimmed); // legacy plain JSON
  const match = /^DSHB(\d+):([\s\S]*)$/.exec(trimmed);
  if (!match) throw new Error('This is not a Dashable dashboard file.');
  const version = parseInt(match[1], 10);
  if (version > VERSION) {
    throw new Error('This dashboard was made with a newer version of Dashable. Update the Home Assistant panel.');
  }
  const inflated = await inflate(base64ToBytes(match[2]));
  return JSON.parse(new TextDecoder().decode(inflated));
};
