import { files } from './files.js';
import { Problem } from './types';

const ready = new Map<string, Uint8Array<ArrayBuffer>>();

/** Τα αρχεία της σελίδας. Καλείται μόνο αφού περάσει ο έλεγχος εισόδου. */
export function serve(request: Request): Response {
  if (request.method !== 'GET' && request.method !== 'HEAD') throw new Problem(405, 'Δεν γίνεται αυτό εδώ.');
  const { pathname } = new URL(request.url), path = pathname === '/index.html' ? '/' : pathname;
  const f = Object.hasOwn(files, path) ? files[path] : undefined;
  if (!f) throw new Problem(404, 'Δεν υπάρχει αυτή η σελίδα.');
  // private: είναι πίσω από είσοδο, άρα μένει μόνο στο κινητό και ελέγχεται κάθε φορά αν άλλαξε.
  const headers = { 'content-type': f.type, etag: `"${f.tag}"`, 'cache-control': 'private, no-cache' };
  if (request.headers.get('if-none-match')?.includes(`"${f.tag}"`)) return new Response(null, { status: 304, headers });
  let data: BodyInit = f.text ?? '';
  if (f.base64) {
    let bytes = ready.get(path);
    if (!bytes) { bytes = Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0)); ready.set(path, bytes); }
    data = bytes;
  }
  return new Response(request.method === 'HEAD' ? null : data, { headers });
}
