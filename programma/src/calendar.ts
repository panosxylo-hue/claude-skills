import { SignJWT, importPKCS8 } from 'jose';
import { addDays, isDate } from '../public/parser.js';
import { athens, shiftMinutes, todayInAthens } from './clock';
import { changeEntry, createEntries, inCalendar, isId, newId, type NewEntry } from './db';
import { Problem, type Env, type Row, type Snapshot } from './types';

const ZONE = 'Europe/Athens';
const DAYS_AHEAD = 60;
export const calendarOn = (env: Env) => !!(env.GOOGLE_SERVICE_ACCOUNT && env.GOOGLE_CALENDAR_ID);

interface GEvent {
  id: string; etag?: string; status?: string; recurrence?: string[]; recurringEventId?: string; summary?: string; location?: string; description?: string;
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

const minutesOf = (e: GEvent) => Math.round((Date.parse(e.end?.dateTime ?? e.start!.dateTime!) - Date.parse(e.start!.dateTime!)) / 60_000);
const daysOf = (e: GEvent) => Math.max(1, Math.round((Date.parse(e.end?.date ?? e.start!.date!) - Date.parse(e.start!.date!)) / 86_400_000));

/** was: όπως ήταν στον τελευταίο συγχρονισμό. now: το συμβάν όπως είναι τώρα στο Google, για να κρατηθεί η πραγματική του διάρκεια. */
export function toEvent(r: Snapshot, was?: Snapshot | null, now?: GEvent | null) {
  const minutes = was && now?.start?.dateTime && was.minutes === r.minutes ? minutesOf(now) : r.minutes;
  const end = r.time ? shiftMinutes(r.date, r.time, minutes) : null;
  const at = (d: string, t: string) => ({ dateTime: `${d}T${t}:00`, timeZone: ZONE, date: null });
  const day = (d: string) => ({ date: d, dateTime: null, timeZone: null });
  return {
    status: 'confirmed', summary: r.title, location: r.place,
    description: [r.phone && `Τηλ: ${r.phone}`, r.notes].filter(Boolean).join('\n'),
    start: end ? at(r.date, r.time) : day(r.date),
    end: end ? at(end.date, end.time) : day(addDays(r.date, now?.start?.date ? daysOf(now) : 1)),
  };
}
/** Μόνο ό,τι άλλαξε στο site, ώστε ό,τι έχει το Google παραπάνω (σύνδεσμοι, πολλές μέρες) να μένει. */
export function changed(was: Snapshot, r: Snapshot, now?: GEvent | null): Partial<ReturnType<typeof toEvent>> {
  const e = toEvent(r, was, now), differs = (...k: (keyof Snapshot)[]) => k.some((x) => was[x] !== r[x]);
  return {
    ...(differs('title') && { summary: e.summary }), ...(differs('place') && { location: e.location }),
    ...(differs('phone', 'notes') && { description: e.description }), ...(differs('date', 'time', 'minutes') && { start: e.start, end: e.end }),
  };
}

const unhtml = (s: string) => s.replace(/<br\s*\/?>|<\/p>|<\/div>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
export function fromEvent(e: GEvent) {
  let date = e.start?.date ?? '', time = '', minutes = 60;
  if (e.start?.dateTime) {
    [date, time] = athens(new Date(e.start.dateTime)).split('T') as [string, string];
    minutes = Math.min(1440, Math.max(5, minutesOf(e)));
  }
  const lines = unhtml(e.description ?? '').split('\n');
  const tel = lines.findIndex((l) => /^\s*Τηλ:/i.test(l));
  const phone = tel < 0 ? '' : lines[tel]!.replace(/^\s*Τηλ:\s*/i, '').trim().slice(0, 40);
  if (tel >= 0) lines.splice(tel, 1);
  return { title: (e.summary ?? '').trim().slice(0, 200) || 'Χωρίς τίτλο', date, time, minutes, place: (e.location ?? '').trim().slice(0, 200), phone, notes: lines.join('\n').trim().slice(0, 1000) };
}

/** Το συμβάν όπως είναι τώρα, ή null αν δεν υπάρχει. */
async function getEvent(env: Env, id: string): Promise<GEvent | null> {
  const r = await google(env, 'GET', `/${id}`);
  if (r.status === 404 || r.status === 410) return null;
  if (!r.ok) throw new Error(`google get ${r.status}`);
  return r.json<GEvent>();
}
/** Αν το ραντεβού έγινε επαναλαμβανόμενο στο Google, το id του δείχνει όλη τη σειρά. Αυτό είναι το id της μιας φοράς. */
const occurrence = (master: GEvent, at: Snapshot) => {
  if (!at.time) return `${master.id}_${at.date.replaceAll('-', '')}`;
  const first = Date.parse(master.start?.dateTime ?? ''), [d, t] = athens(new Date(first)).split('T') as [string, string];
  const wall = (x: string, y: string) => Date.parse(`${x}T${y}:00Z`);
  const utc = new Date(first + wall(at.date, at.time) - wall(d, t));
  return `${master.id}_${utc.toISOString().replace(/[-:]|\.\d+/g, '')}`;
};

type Pending = Row & { was: string | null };
type Pushed = { id: string; version: number; gcal_id: string; gcal_etag: string };
async function pushOne(env: Env, r: Pending): Promise<Pushed> {
  const done = (gcal_id: string, gcal_etag = ''): Pushed => ({ id: r.id, version: r.version, gcal_id, gcal_etag });
  const wanted = inCalendar(r), last = r.was ? (JSON.parse(r.was) as Snapshot) : null;
  // Ό,τι είχε το Google στον τελευταίο συγχρονισμό, αν ήταν εκεί.
  const was = last && r.gcal_id && inCalendar({ ...r, ...last }) ? last : null;
  if (!wanted && !r.gcal_id && !r.tried) return done('');
  if (wanted && was && !Object.keys(changed(was, r)).length) return done(r.gcal_id, r.gcal_etag); // π.χ. μόνο το «Έγινε»

  let id = r.gcal_id || r.id, series = false;
  let now = r.gcal_id || r.tried ? await getEvent(env, id) : null;
  if (now?.recurrence) { series = true; id = occurrence(now, was ?? last ?? r); now = await getEvent(env, id); }

  if (!wanted) {
    if (now && now.status !== 'cancelled') {
      const x = await google(env, 'DELETE', `/${id}`);
      if (!x.ok && x.status !== 404 && x.status !== 410) throw new Error(`google delete ${x.status}`);
    }
    return done(id);
  }
  const live = now && now.status !== 'cancelled' ? now : null;
  let x: Response;
  if (now) x = await google(env, 'PATCH', `/${id}`, live && was ? changed(was, r, live) : toEvent(r));
  else {
    if (series) id = newId(); else id = r.id;
    x = await google(env, 'POST', '', { id, ...toEvent(r) });
    // 409: το id υπάρχει ήδη (χάθηκε η προηγούμενη απάντηση ή είχε σβηστεί). Το ίδιο id το επαναφέρει.
    if (x.status === 409) x = await google(env, 'PATCH', `/${id}`, toEvent(r));
  }
  if (!x.ok) throw new Error(`google write ${x.status}`);
  const e = await x.json<GEvent>();
  // Αν είχε αλλάξει και από εκεί, δεν κρατάμε το νέο etag, ώστε ο επόμενος γύρος να φέρει και τη δική τους αλλαγή.
  return done(e.id, live && was && live.etag !== r.gcal_etag ? '' : e.etag);
}

/** Στέλνει στο Google Calendar ό,τι δεν έχει περάσει ακόμη. Αν αποτύχει, το ξαναδοκιμάζει το επόμενο λεπτό. */
export async function pushPending(env: Env, ids?: string[]): Promise<void> {
  if (!calendarOn(env) || (ids && !ids.length)) return;
  const only = ids ? ' AND e.id IN (SELECT value FROM json_each(?))' : '';
  const q = env.DB.prepare(`SELECT e.*, r.data AS was FROM entries e LEFT JOIN revisions r ON r.entry_id = e.id AND r.version = e.synced WHERE e.synced < e.version${only} ORDER BY e.updated_at LIMIT 12`);
  const { results } = await (ids ? q.bind(JSON.stringify(ids)) : q).all<Pending>();
  if (!results.length) return;
  await accessToken(env);
  const first = results.filter((r) => inCalendar(r) && !r.gcal_id && !r.tried).map((r) => r.id);
  if (first.length) await env.DB.prepare('UPDATE entries SET tried = 1 WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(first)).run();
  const settled = await Promise.allSettled(results.map((r) => pushOne(env, r)));
  const ok = settled.flatMap((s) => (s.status === 'fulfilled' ? [s.value] : []));
  for (const s of settled) if (s.status === 'rejected') console.error('calendar', String(s.reason));
  if (!ok.length) return;
  // Αν τελειώσει τελευταία μια παλιότερη αποστολή, το synced γυρνά πίσω και η νεότερη έκδοση ξαναστέλνεται.
  await env.DB.prepare(
    `UPDATE entries SET synced = j.version, gcal_id = CASE WHEN j.gcal_id = '' THEN entries.gcal_id ELSE j.gcal_id END, gcal_etag = j.gcal_etag
     FROM (SELECT json_extract(value, '$.id') id, json_extract(value, '$.version') version, json_extract(value, '$.gcal_id') gcal_id, json_extract(value, '$.gcal_etag') gcal_etag FROM json_each(?)) j
     WHERE entries.id = j.id`,
  ).bind(JSON.stringify(ok)).run();
}

/** Φέρνει όσα άλλαξαν ή προστέθηκαν απευθείας στο Google Calendar. */
export async function pull(env: Env): Promise<void> {
  if (!calendarOn(env)) return;
  const today = todayInAthens(), from = addDays(today, -1), to = addDays(today, DAYS_AHEAD);
  // Οι δικές μας γραμμές διαβάζονται ΠΡΙΝ από τη λίστα: αν κάτι αλλάξει στο μεταξύ, ο έλεγχος έκδοσης το πιάνει.
  const { results: ours } = await env.DB.prepare("SELECT * FROM entries WHERE deleted = 0 AND date >= ? AND date <= ? AND gcal_id <> ''").bind(from, to).all<Row>();
  const listed: GEvent[] = [];
  let page = '', pages = 0;
  do {
    const q = new URLSearchParams({ singleEvents: 'true', showDeleted: 'true', maxResults: '250', timeMin: `${from}T00:00:00Z`, timeMax: `${to}T00:00:00Z`, ...(page ? { pageToken: page } : {}) });
    const r = await google(env, 'GET', `?${q}`);
    if (!r.ok) throw new Error(`google list ${r.status}`);
    const j = await r.json<{ items?: GEvent[]; nextPageToken?: string }>();
    listed.push(...(j.items ?? []));
    page = j.nextPageToken ?? '';
  } while (page && ++pages < 4);

  const byEvent = new Map(ours.map((r) => [r.gcal_id, r])), pairs: { row: Row; e: GEvent }[] = [], strangers: GEvent[] = [];
  const known = new Set(listed.map((e) => e.id)), relinked = new Set<string>();
  for (const e of listed) {
    const row = byEvent.get(e.id);
    if (row) { pairs.push({ row, e }); continue; }
    if (e.status === 'cancelled') continue;
    // Ραντεβού του site που έγινε επαναλαμβανόμενο: η πρώτη φορά στην ίδια μέρα είναι το ίδιο ραντεβού.
    const series = e.recurringEventId ? byEvent.get(e.recurringEventId) : undefined;
    if (series && !known.has(series.gcal_id) && !relinked.has(series.id) && series.synced >= series.version && fromEvent(e).date === series.date) { relinked.add(series.id); pairs.push({ row: series, e }); } else strangers.push(e);
  }
  const fresh: NewEntry[] = [];
  let asks = 0;
  if (strangers.length) {
    // Ίσως είναι δικά μας που είχαν διαγραφεί ή ήταν έξω από το παράθυρο.
    const { results } = await env.DB.prepare('SELECT * FROM entries WHERE gcal_id IN (SELECT value FROM json_each(?1)) AND gcal_id <> \'\' UNION SELECT * FROM entries WHERE id IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(strangers.map((e) => e.id))).all<Row>();
    const mine = new Map(results.flatMap((r) => [[r.id, r], [r.gcal_id || r.id, r]] as [string, Row][]));
    for (const e of strangers) {
      const row = mine.get(e.id);
      if (row) {
        // Η γραμμή διαβάστηκε μετά τη λίστα, οπότε ρωτάμε ξανά για το συμβάν πριν αλλάξουμε κάτι.
        if (row.synced < row.version || (!row.deleted && e.etag === row.gcal_etag) || asks >= 5) continue;
        asks++;
        const again = await getEvent(env, e.id);
        if (again && again.status !== 'cancelled' && !again.recurrence) pairs.push({ row, e: again });
      } else if (!isId(e.id)) {
        const f = fromEvent(e);
        if (isDate(f.date) && fresh.length < 30) fresh.push({ ...f, type: f.time ? 'appt' : 'task', reminder: 'none', gcal_id: e.id, gcal_etag: e.etag ?? '', synced: 1 });
      }
    }
  }
  // Ό,τι μετακινήθηκε έξω από το παράθυρο των 60 ημερών δεν φαίνεται στη λίστα, οπότε το ρωτάμε ξεχωριστά.
  const missing = page ? [] : ours.filter((r) => r.date >= today && r.date < addDays(to, -1) && inCalendar(r) && !known.has(r.gcal_id) && !relinked.has(r.id) && r.synced >= r.version).slice(0, 5);
  for (const row of missing) {
    const e = await getEvent(env, row.gcal_id);
    if (!e?.recurrence) pairs.push({ row, e: e ?? { id: row.gcal_id, status: 'cancelled' } });
  }

  const links: { id: string; version: number; gcal_id: string; etag: string }[] = [];
  let changes = 0;
  for (const { row, e } of pairs) {
    const gone = e.status === 'cancelled';
    if (row.synced < row.version) continue; // η δική μας αλλαγή προηγείται
    if (gone ? row.deleted || !inCalendar(row) : !row.deleted && e.id === row.gcal_id && e.etag === row.gcal_etag) continue;
    const f = gone ? null : fromEvent(e);
    if (f && !isDate(f.date)) continue;
    const same = f && !row.deleted && f.title === row.title && f.date === row.date && f.time === row.time && f.place === row.place && f.phone === row.phone && f.notes === row.notes && (f.minutes === row.minutes || !f.time);
    if (same) { links.push({ id: row.id, version: row.version, gcal_id: e.id, etag: e.etag ?? '' }); continue; }
    if (++changes > 8) continue; // τα υπόλοιπα στον επόμενο γύρο
    try {
      await changeEntry(env, row.id, row.version, { action: 'calendar', by: 'calendar', patch: f ? { ...f, deleted: 0 } : { deleted: 1 }, gcal: { id: e.id, etag: e.etag ?? '' } });
    } catch (err) { if (!(err instanceof Problem)) throw err; }
  }
  if (links.length) await env.DB.prepare("UPDATE entries SET gcal_id = j.gcal_id, gcal_etag = j.etag FROM (SELECT json_extract(value, '$.id') id, json_extract(value, '$.version') version, json_extract(value, '$.gcal_id') gcal_id, json_extract(value, '$.etag') etag FROM json_each(?)) j WHERE entries.id = j.id AND entries.version = j.version").bind(JSON.stringify(links)).run();
  if (fresh.length) await createEntries(env, fresh, { batch: newId(), origin: 'calendar', text: '', by: 'calendar' });
}
