import { SignJWT, importPKCS8 } from 'jose';
import { addDays, isDate } from '../public/parser.js';
import { athens, shiftMinutes, todayInAthens } from './clock';
import { changeEntry, createEntries, inCalendar, newId, type NewEntry } from './db';
import { Problem, type Env, type Row } from './types';

const ZONE = 'Europe/Athens';
const DAYS_AHEAD = 60;
export const calendarOn = (env: Env) => !!(env.GOOGLE_SERVICE_ACCOUNT && env.GOOGLE_CALENDAR_ID);

interface GEvent {
  id: string; etag?: string; status?: string; summary?: string; location?: string; description?: string;
  start?: { date?: string; dateTime?: string }; end?: { date?: string; dateTime?: string };
}

let token: { value: string; until: number; who: string } | null = null;
async function accessToken(env: Env): Promise<string> {
  const sa = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT!) as { client_email: string; private_key: string };
  if (token && token.who === sa.client_email && token.until > Date.now() + 60_000) return token.value;
  const assertion = await new SignJWT({ scope: 'https://www.googleapis.com/auth/calendar.events' })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' }).setIssuer(sa.client_email).setAudience('https://oauth2.googleapis.com/token')
    .setIssuedAt().setExpirationTime('1h').sign(await importPKCS8(sa.private_key, 'RS256'));
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', signal: AbortSignal.timeout(8000),
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  });
  if (!r.ok) throw new Error(`google token ${r.status}`);
  const j = await r.json<{ access_token: string; expires_in: number }>();
  token = { value: j.access_token, until: Date.now() + j.expires_in * 1000, who: sa.client_email };
  return token.value;
}

async function google(env: Env, method: string, path = '', body?: unknown): Promise<Response> {
  return fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(env.GOOGLE_CALENDAR_ID!)}/events${path}`, {
    method, signal: AbortSignal.timeout(8000),
    headers: { authorization: `Bearer ${await accessToken(env)}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

export function toEvent(r: Row) {
  const end = r.time ? shiftMinutes(r.date, r.time, r.minutes) : null;
  const at = (d: string, t: string) => ({ dateTime: `${d}T${t}:00`, timeZone: ZONE, date: null });
  const day = (d: string) => ({ date: d, dateTime: null, timeZone: null });
  return {
    status: 'confirmed', summary: r.title, location: r.place,
    description: [r.phone && `Τηλ: ${r.phone}`, r.notes].filter(Boolean).join('\n'),
    start: end ? at(r.date, r.time) : day(r.date),
    end: end ? at(end.date, end.time) : day(addDays(r.date, 1)),
  };
}

const unhtml = (s: string) => s.replace(/<br\s*\/?>|<\/p>|<\/div>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
export function fromEvent(e: GEvent) {
  let date = e.start?.date ?? '', time = '', minutes = 60;
  if (e.start?.dateTime) {
    const s = new Date(e.start.dateTime), f = e.end?.dateTime ? new Date(e.end.dateTime) : s;
    [date, time] = athens(s).split('T') as [string, string];
    minutes = Math.min(1440, Math.max(5, Math.round((f.getTime() - s.getTime()) / 60_000)));
  }
  const lines = unhtml(e.description ?? '').split('\n');
  const tel = lines.findIndex((l) => /^\s*Τηλ:/i.test(l));
  const phone = tel < 0 ? '' : lines[tel]!.replace(/^\s*Τηλ:\s*/i, '').trim().slice(0, 40);
  if (tel >= 0) lines.splice(tel, 1);
  return { title: (e.summary ?? '').trim().slice(0, 200) || 'Χωρίς τίτλο', date, time, minutes, place: (e.location ?? '').trim().slice(0, 200), phone, notes: lines.join('\n').trim().slice(0, 1000) };
}

async function pushOne(env: Env, r: Row): Promise<{ id: string; version: number; gcal_id: string; gcal_etag: string }> {
  const done = (gcal_id = '', gcal_etag = '') => ({ id: r.id, version: r.version, gcal_id, gcal_etag });
  if (!inCalendar(r)) {
    if (!r.gcal_id) return done();
    const x = await google(env, 'DELETE', `/${r.gcal_id}`);
    if (!x.ok && x.status !== 404 && x.status !== 410) throw new Error(`google delete ${x.status}`);
    return done();
  }
  const body = toEvent(r);
  let id = r.gcal_id || r.id;
  let x = r.gcal_id ? await google(env, 'PATCH', `/${id}`, body) : await google(env, 'POST', '', { id, ...body });
  if (r.gcal_id && (x.status === 404 || x.status === 410)) { id = r.id; x = await google(env, 'POST', '', { id, ...body }); }
  // 409: το συμβάν υπάρχει ήδη (π.χ. χάθηκε η προηγούμενη απάντηση ή είχε σβηστεί). Το ίδιο id το επαναφέρει.
  if (x.status === 409) x = await google(env, 'PATCH', `/${id}`, body);
  if (!x.ok) throw new Error(`google write ${x.status}`);
  const e = await x.json<GEvent>();
  return done(e.id, e.etag ?? '');
}

/** Στέλνει στο Google Calendar ό,τι δεν έχει περάσει ακόμη. Αν αποτύχει, το ξαναδοκιμάζει το επόμενο λεπτό. */
export async function pushPending(env: Env, ids?: string[]): Promise<void> {
  if (!calendarOn(env) || (ids && !ids.length)) return;
  const only = ids ? ' AND id IN (SELECT value FROM json_each(?))' : '';
  const q = env.DB.prepare(`SELECT * FROM entries WHERE synced < version${only} ORDER BY updated_at LIMIT 12`);
  const { results } = await (ids ? q.bind(JSON.stringify(ids)) : q).all<Row>();
  if (!results.length) return;
  await accessToken(env);
  const settled = await Promise.allSettled(results.map((r) => pushOne(env, r)));
  const ok = settled.flatMap((s) => (s.status === 'fulfilled' ? [s.value] : []));
  for (const s of settled) if (s.status === 'rejected') console.error('calendar', String(s.reason));
  if (!ok.length) return;
  await env.DB.prepare(
    `UPDATE entries SET synced = j.version, gcal_id = j.gcal_id, gcal_etag = j.gcal_etag
     FROM (SELECT json_extract(value, '$.id') id, json_extract(value, '$.version') version, json_extract(value, '$.gcal_id') gcal_id, json_extract(value, '$.gcal_etag') gcal_etag FROM json_each(?)) j
     WHERE entries.id = j.id`,
  ).bind(JSON.stringify(ok)).run();
}

/** Φέρνει όσα άλλαξαν ή προστέθηκαν απευθείας στο Google Calendar. */
export async function pull(env: Env): Promise<void> {
  if (!calendarOn(env)) return;
  const today = todayInAthens(), from = addDays(today, -1), to = addDays(today, DAYS_AHEAD);
  const events: GEvent[] = [];
  let page = '';
  do {
    const q = new URLSearchParams({ singleEvents: 'true', showDeleted: 'true', maxResults: '250', timeMin: `${from}T00:00:00Z`, timeMax: `${to}T00:00:00Z`, ...(page ? { pageToken: page } : {}) });
    const r = await google(env, 'GET', `?${q}`);
    if (!r.ok) throw new Error(`google list ${r.status}`);
    const j = await r.json<{ items?: GEvent[]; nextPageToken?: string }>();
    events.push(...(j.items ?? []));
    page = j.nextPageToken ?? '';
  } while (page && events.length < 2000);

  const { results } = await env.DB.prepare("SELECT * FROM entries WHERE gcal_id <> ''").all<Row>();
  const byEvent = new Map(results.map((r) => [r.gcal_id, r]));
  const seen = new Set(events.map((e) => e.id));
  // Ό,τι μετακινήθηκε έξω από το παράθυρο των 60 ημερών δεν φαίνεται στη λίστα, οπότε το ρωτάμε ξεχωριστά.
  const missing = page ? [] : results.filter((r) => !r.deleted && r.date > addDays(from, 1) && r.date < addDays(to, -1) && !seen.has(r.gcal_id) && r.synced >= r.version).slice(0, 5);
  for (const m of missing) {
    const r = await google(env, 'GET', `/${m.gcal_id}`);
    if (r.ok) events.push(await r.json<GEvent>());
    else if (r.status === 404 || r.status === 410) events.push({ id: m.gcal_id, status: 'cancelled' });
  }

  const fresh: NewEntry[] = [];
  const etags: { id: string; etag: string }[] = [];
  let changes = 0;
  for (const e of events) {
    const row = byEvent.get(e.id), gone = e.status === 'cancelled';
    if (!row) {
      if (gone || /^[0-9a-f]{32}$/.test(e.id)) continue; // δικό μας συμβάν που γράφεται αυτή τη στιγμή
      const f = fromEvent(e);
      if (isDate(f.date) && fresh.length < 30) fresh.push({ ...f, type: f.time ? 'appt' : 'task', reminder: 'none', gcal_id: e.id, gcal_etag: e.etag ?? '', synced: 1 });
      continue;
    }
    if (row.synced < row.version || (!gone && e.etag === row.gcal_etag)) continue; // η δική μας αλλαγή προηγείται
    const f = gone ? null : fromEvent(e);
    if (f && !isDate(f.date)) continue;
    const same = f && f.title === row.title && f.date === row.date && f.time === row.time && f.place === row.place && f.phone === row.phone && f.notes === row.notes && (f.minutes === row.minutes || !f.time);
    if (same) { etags.push({ id: row.id, etag: e.etag ?? '' }); continue; }
    if (++changes > 12) continue; // τα υπόλοιπα στον επόμενο γύρο
    try {
      await changeEntry(env, row.id, row.version, { action: 'calendar', by: 'calendar', patch: f ?? { deleted: 1 }, gcal: f ? { id: e.id, etag: e.etag ?? '' } : { id: '', etag: '' } });
    } catch (err) { if (!(err instanceof Problem)) throw err; }
  }
  if (etags.length) await env.DB.prepare("UPDATE entries SET gcal_etag = j.etag FROM (SELECT json_extract(value, '$.id') id, json_extract(value, '$.etag') etag FROM json_each(?)) j WHERE entries.id = j.id").bind(JSON.stringify(etags)).run();
  if (fresh.length) await createEntries(env, fresh, { batch: newId(), origin: 'calendar', text: '', by: 'calendar' });
}
