import { athens } from './clock';
import type { Env, Row } from './types';

const enc = new TextEncoder();
const b64 = (b: ArrayBuffer | Uint8Array) => Buffer.from(b as Uint8Array).toString('base64url');
const raw = (s: string) => new Uint8Array(Buffer.from(s, 'base64url'));
const cat = (...a: Uint8Array[]) => new Uint8Array(Buffer.concat(a));
export interface Device { endpoint: string; p256dh: string; auth: string }

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, bytes: number) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bytes * 8));
}

/** Κρυπτογράφηση μηνύματος κατά RFC 8291 (aes128gcm). Το fixed υπάρχει για τον έλεγχο με το παράδειγμα του RFC. */
export async function encrypt(message: string, to: Pick<Device, 'p256dh' | 'auth'>, fixed?: { salt: Uint8Array; keys: CryptoKeyPair }): Promise<Uint8Array> {
  const ec = { name: 'ECDH', namedCurve: 'P-256' };
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const keys = fixed?.keys ?? (await crypto.subtle.generateKey(ec, true, ['deriveBits'])) as CryptoKeyPair;
  const theirs = raw(to.p256dh);
  const ours = new Uint8Array((await crypto.subtle.exportKey('raw', keys.publicKey)) as ArrayBuffer);
  const pub = await crypto.subtle.importKey('raw', theirs, ec, false, []);
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: pub } as never, keys.privateKey, 256));
  const ikm = await hkdf(raw(to.auth), secret, cat(enc.encode('WebPush: info\0'), theirs, ours), 32);
  const key = await crypto.subtle.importKey('raw', await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, cat(enc.encode(message), new Uint8Array([2]))));
  return cat(salt, new Uint8Array([0, 0, 16, 0, ours.length]), ours, body);
}

interface Vapid { pub: string; jwk: JsonWebKey }
/** Τα κλειδιά φτιάχνονται μία φορά, την πρώτη φορά που χρειάζονται, και μένουν στη βάση. */
async function vapid(env: Env): Promise<Vapid> {
  const read = () => env.DB.prepare("SELECT value FROM settings WHERE key = 'vapid'").first<{ value: string }>();
  let row = await read();
  if (!row) {
    const k = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
    const value = JSON.stringify({ pub: b64((await crypto.subtle.exportKey('raw', k.publicKey)) as ArrayBuffer), jwk: await crypto.subtle.exportKey('jwk', k.privateKey) });
    await env.DB.prepare("INSERT INTO settings (key, value) VALUES ('vapid', ?) ON CONFLICT DO NOTHING").bind(value).run();
    row = await read();
  }
  return JSON.parse(row!.value) as Vapid;
}
export const publicKey = async (env: Env) => (await vapid(env)).pub;

async function send(env: Env, v: Vapid, d: Device, payload: string): Promise<number> {
  const key = await crypto.subtle.importKey('jwk', v.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const part = (o: unknown) => b64(enc.encode(JSON.stringify(o)));
  const head = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(d.endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: `https://${env.TEAM_DOMAIN || 'localhost'}` })}`;
  const sig = b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(head)));
  const r = await fetch(d.endpoint, {
    method: 'POST', signal: AbortSignal.timeout(8000), body: await encrypt(payload, d),
    headers: { authorization: `vapid t=${head}.${sig}, k=${v.pub}`, 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '1800', urgency: 'high' },
  });
  return r.status;
}

/** Μόνο οι γνωστές υπηρεσίες ειδοποιήσεων, ώστε το site να μη στέλνει αιτήματα όπου του πουν. */
export function okEndpoint(s: string): boolean {
  try {
    const u = new URL(s);
    return u.protocol === 'https:' && /(^|\.)(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/.test(u.hostname);
  } catch { return false; }
}

export function reminderText(r: Row, now: string): { title: string; body: string } {
  const day = r.date === now.slice(0, 10) ? '' : 'Αύριο ';
  return { title: r.title, body: [r.time ? `${day}στις ${r.time}` : day ? 'Αύριο' : 'Σήμερα', r.place, r.phone && `Τηλ. ${r.phone}`].filter(Boolean).join(', ').replace(/^στις/, 'Στις') };
}

export async function sendDue(env: Env, at = new Date()): Promise<number> {
  const now = athens(at), since = athens(new Date(at.getTime() - 30 * 60_000));
  const devices = (await env.DB.prepare('SELECT endpoint, p256dh, auth FROM devices LIMIT 8').all<Device>()).results;
  if (!devices.length) return 0;
  // Το σημαδεύει πρώτα και στέλνει μετά, ώστε να μη χτυπήσει ποτέ δύο φορές για το ίδιο.
  const due = (await env.DB.prepare('UPDATE entries SET reminded_at = remind_at WHERE id IN (SELECT id FROM entries WHERE remind_at > ?1 AND remind_at <= ?2 AND reminded_at <> remind_at AND deleted = 0 AND done = 0 LIMIT 5) RETURNING *').bind(since, now).all<Row>()).results;
  if (!due.length) return 0;
  const v = await vapid(env);
  const gone = new Set<string>(), failed: string[] = [];
  for (const r of due) {
    const payload = JSON.stringify({ ...reminderText(r, now), id: r.id, date: r.date });
    const codes = await Promise.all(devices.map((d) => send(env, v, d, payload).catch(() => 0)));
    codes.forEach((c, i) => { if (c === 404 || c === 410) gone.add(devices[i]!.endpoint); else if (c < 200 || c > 299) console.error('push', c); });
    if (!codes.some((c) => c >= 200 && c < 300)) failed.push(r.id);
  }
  if (gone.size) await env.DB.prepare('DELETE FROM devices WHERE endpoint IN (SELECT value FROM json_each(?))').bind(JSON.stringify([...gone])).run();
  if (failed.length) await env.DB.prepare("UPDATE entries SET reminded_at = '' WHERE id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(failed)).run();
  return due.length - failed.length;
}
