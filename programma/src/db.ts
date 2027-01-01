import { z } from 'zod';
import { defaultReminder, isDate, isTime } from '../public/parser.js';
import { remindAt, todayInAthens } from './clock';
import { addDays } from '../public/parser.js';
import { Problem, type Action, type Actor, type Env, type Fields, type Origin, type Row, type Snapshot } from './types';

const text = (max: number) => z.string().trim().max(max).default('');
export const fieldsSchema = z.object({
  type: z.enum(['appt', 'call', 'task', 'rem']),
  title: z.string().trim().min(1, 'Γράψε τι είναι.').max(200),
  date: z.string().refine(isDate, 'Διάλεξε ημερομηνία.'),
  time: z.string().refine((t) => t === '' || isTime(t), 'Η ώρα δεν είναι σωστή.').default(''),
  place: text(200),
  phone: text(40),
  notes: text(1000),
  reminder: z.enum(['none', 'at', 'h1', 'morning']).optional(),
}).transform((f): Fields => ({ ...f, reminder: f.reminder ?? defaultReminder(f.type, f.time) as Fields['reminder'] }));
export const newId = () => crypto.randomUUID().replaceAll('-', '');
export const isId = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{32}$/.test(s);

const SNAP = ['type', 'title', 'date', 'time', 'place', 'phone', 'notes', 'reminder', 'done', 'deleted', 'minutes'] as const;
export const snapshot = (r: Snapshot): Snapshot => Object.fromEntries(SNAP.map((k) => [k, r[k]])) as unknown as Snapshot;

export type NewEntry = Fields & Partial<Pick<Row, 'minutes' | 'gcal_id' | 'gcal_etag' | 'synced'>>;

/** Γράφει όλες τις καταχωρίσεις, το ιστορικό τους και το αρχικό μήνυμα μαζί: ή όλα ή τίποτα. */
export async function createEntries(env: Env, items: NewEntry[], meta: { batch: string; origin: Origin; text: string; by: Actor }): Promise<Row[]> {
  const at = new Date().toISOString();
  const rows = items.map((f) => {
    const snap: Snapshot = { ...snapshot({ done: 0, deleted: 0, minutes: 60, ...f } as Snapshot), minutes: f.minutes ?? (f.type === 'appt' ? 60 : 30) };
    return { ...snap, id: newId(), remind_at: remindAt(f), gcal_id: f.gcal_id ?? '', gcal_etag: f.gcal_etag ?? '', synced: f.synced ?? 0, data: JSON.stringify(snap) };
  });
  const col = (k: string) => `json_extract(value, '$.${k}')`;
  const json = JSON.stringify(rows);
  try {
    await env.DB.batch([
      env.DB.prepare('INSERT INTO intakes (id, origin, text, at, by) VALUES (?, ?, ?, ?, ?)').bind(meta.batch, meta.origin, meta.text.slice(0, 8000), at, meta.by),
      env.DB.prepare(
        `INSERT INTO entries (id, version, batch_id, origin, ${SNAP.join(', ')}, remind_at, gcal_id, gcal_etag, synced, created_at, created_by, updated_at)
         SELECT ${col('id')}, 1, ?2, ?3, ${SNAP.map(col).join(', ')}, ${col('remind_at')}, ${col('gcal_id')}, ${col('gcal_etag')}, ${col('synced')}, ?4, ?5, ?4 FROM json_each(?1)`,
      ).bind(json, meta.batch, meta.origin, at, meta.by),
      env.DB.prepare(`INSERT INTO revisions (entry_id, version, action, data, at, by) SELECT ${col('id')}, 1, 'create', ${col('data')}, ?2, ?3 FROM json_each(?1)`).bind(json, at, meta.by),
    ]);
  } catch (e) {
    // Το ίδιο αίτημα δεύτερη φορά (κακό σήμα, διπλό πάτημα): δίνει ό,τι είχε ήδη περάσει.
    if (/UNIQUE/i.test(String(e)) && (await hasIntake(env, meta.batch))) return batchRows(env, meta.batch);
    throw e;
  }
  return batchRows(env, meta.batch);
}

export const hasIntake = async (env: Env, id: string) => !!(await env.DB.prepare('SELECT 1 FROM intakes WHERE id = ?').bind(id).first());
export const intakeText = async (env: Env, id: string) => (await env.DB.prepare('SELECT text FROM intakes WHERE id = ?').bind(id).first<{ text: string }>())?.text ?? '';
export const batchRows = async (env: Env, batch: string) => (await env.DB.prepare('SELECT * FROM entries WHERE batch_id = ? AND deleted = 0 ORDER BY date, time = \'\', time, rowid').bind(batch).all<Row>()).results;
export const listEntries = async (env: Env) => (await env.DB.prepare('SELECT * FROM entries WHERE deleted = 0 AND date >= ? ORDER BY date, time = \'\', time, rowid LIMIT 2000').bind(addDays(todayInAthens(), -31)).all<Row>()).results;

/** Σελίδες των 60, από το πιο πρόσφατο προς τα πίσω. Το next δείχνει από πού συνεχίζει η επόμενη. */
async function page(env: Env, where: string, key: string, after: string | null): Promise<{ rows: Row[]; next: string }> {
  const [a, b = ''] = (after || '~').slice(0, 100).split('_');
  const { results } = await env.DB.prepare(`SELECT *, ${key} AS k FROM entries WHERE ${where} AND (${key}, id) < (?, ?) ORDER BY ${key} DESC, id DESC LIMIT 61`).bind(a, b).all<Row & { k: string }>();
  const rows = results.slice(0, 60), last = rows.at(-1);
  return { rows, next: results.length > 60 && last ? `${last.k}_${last.id}` : '' };
}
export const listDeleted = (env: Env, after: string | null) => page(env, 'deleted = 1', 'updated_at', after);
/** Ό,τι είναι παλιότερο από τις 31 μέρες που δείχνει η αρχική. */
export const listOlder = (env: Env, after: string | null) => page(env, `deleted = 0 AND date < '${addDays(todayInAthens(), -31)}'`, "date || 'T' || time", after);
export const getEntry = (env: Env, id: string) => env.DB.prepare('SELECT * FROM entries WHERE id = ?').bind(id).first<Row>();

export interface Change { action: Action; patch: Partial<Snapshot>; by: Actor; gcal?: { id: string; etag: string } }

/** Κάθε αλλαγή προσθέτει μια έκδοση. Αν άλλαξε στο μεταξύ από αλλού, σταματά με 409 αντί να γράψει από πάνω. */
export async function changeEntry(env: Env, id: string, version: number, c: Change): Promise<Row> {
  const row = await getEntry(env, id);
  if (!row) throw new Problem(404, 'Δεν βρέθηκε αυτή η καταχώριση.');
  if (row.version !== version) {
    // Η ίδια αλλαγή ξανά, επειδή χάθηκε η απάντηση: έχει ήδη γίνει.
    if (!c.gcal && SNAP.every((k) => !(k in c.patch) || c.patch[k] === row[k])) return row;
    throw new Problem(409, 'Άλλαξε στο μεταξύ από άλλη συσκευή. Δες την πιο πρόσφατη μορφή.', { entry: view(row, true) });
  }
  const next: Row = { ...row, ...c.patch };
  if (SNAP.every((k) => next[k] === row[k])) return row;
  next.version = version + 1;
  next.remind_at = remindAt(next);
  next.updated_at = new Date().toISOString();
  next.allday = c.gcal ? (next.time ? 0 : 1) : next.time ? 0 : row.allday;
  if (c.gcal) { next.gcal_id = c.gcal.id; next.gcal_etag = c.gcal.etag; next.synced = next.version; }
  const cols = [...SNAP, 'version', 'remind_at', 'updated_at', 'gcal_id', 'gcal_etag', 'synced', 'allday'] as const;
  try {
    await env.DB.batch([
      env.DB.prepare(`UPDATE entries SET ${cols.map((k) => `${k} = ?`).join(', ')} WHERE id = ? AND version = ?`).bind(...cols.map((k) => next[k]), id, version),
      env.DB.prepare('INSERT INTO revisions (entry_id, version, action, data, at, by) VALUES (?, ?, ?, ?, ?, ?)').bind(id, next.version, c.action, JSON.stringify(snapshot(next)), next.updated_at, c.by),
    ]);
  } catch (e) {
    if (/UNIQUE/i.test(String(e))) throw new Problem(409, 'Άλλαξε στο μεταξύ από άλλη συσκευή. Δοκίμασε ξανά.');
    throw e;
  }
  return next;
}

export interface Revision { version: number; action: Action; at: string; by: Actor; data: Snapshot }
export async function history(env: Env, id: string): Promise<Revision[]> {
  const { results } = await env.DB.prepare('SELECT version, action, at, by, data FROM revisions WHERE entry_id = ? ORDER BY version DESC LIMIT 100').bind(id).all<Omit<Revision, 'data'> & { data: string }>();
  return results.map((r) => ({ ...r, data: JSON.parse(r.data) as Snapshot }));
}
export async function revisionData(env: Env, id: string, version: number): Promise<Snapshot> {
  const r = await env.DB.prepare('SELECT data FROM revisions WHERE entry_id = ? AND version = ?').bind(id, version).first<{ data: string }>();
  if (!r) throw new Problem(404, 'Δεν βρέθηκε η προηγούμενη μορφή.');
  return JSON.parse(r.data) as Snapshot;
}

/** Αναίρεση ολόκληρης προσθήκης. Το ιστορικό κρατά και την προσθήκη και την αναίρεση. */
export async function undoBatch(env: Env, batch: string, by: Actor): Promise<string[]> {
  const rows = await batchRows(env, batch);
  if (!rows.length) return [];
  const at = new Date().toISOString();
  const json = JSON.stringify(rows.map((r) => ({ id: r.id, from: r.version, to: r.version + 1, data: JSON.stringify(snapshot({ ...r, deleted: 1 })) })));
  await env.DB.batch([
    env.DB.prepare("INSERT INTO revisions (entry_id, version, action, data, at, by) SELECT json_extract(value, '$.id'), json_extract(value, '$.to'), 'delete', json_extract(value, '$.data'), ?2, ?3 FROM json_each(?1)").bind(json, at, by),
    env.DB.prepare("UPDATE entries SET deleted = 1, version = version + 1, updated_at = ?2 WHERE id IN (SELECT json_extract(value, '$.id') FROM json_each(?1))").bind(json, at),
  ]);
  return rows.map((r) => r.id);
}

/** Κρατά το id μιας φωτογραφίας όσο διαβάζεται. false: το διαβάζει ήδη άλλο αίτημα. Μετά από 3 λεπτά θεωρείται χαμένο. */
export const claim = async (env: Env, id: string) => !!(await env.DB.prepare('INSERT INTO reading (id, at) VALUES (?1, ?2) ON CONFLICT (id) DO UPDATE SET at = ?2 WHERE at < ?3 RETURNING id').bind(id, new Date().toISOString(), new Date(Date.now() - 180_000).toISOString()).first());
export const release = (env: Env, id: string) => env.DB.prepare('DELETE FROM reading WHERE id = ?').bind(id).run();

/** Μετρά μία χρήση και λέει αν χωρά στο ημερήσιο όριο. Ατομικά, ώστε δύο κινητά μαζί να μην το ξεπερνούν. */
export async function spend(env: Env, kind: string, limit: number): Promise<number | null> {
  const r = await env.DB.prepare('INSERT INTO usage (day, kind, n) SELECT ?1, ?2, 1 WHERE ?3 > 0 ON CONFLICT (day, kind) DO UPDATE SET n = n + 1 WHERE n < ?3 RETURNING n').bind(todayInAthens(), kind, limit).first<{ n: number }>();
  return r ? limit - r.n : null;
}
export const refund = (env: Env, kind: string) => env.DB.prepare('UPDATE usage SET n = max(0, n - 1) WHERE day = ? AND kind = ?').bind(todayInAthens(), kind).run();
export async function used(env: Env, kind: string): Promise<number> {
  return (await env.DB.prepare('SELECT n FROM usage WHERE day = ? AND kind = ?').bind(todayInAthens(), kind).first<{ n: number }>())?.n ?? 0;
}

/** Ό,τι βλέπει το κινητό. calendar: ok | pending | '' (δεν πάει στο ημερολόγιο) */
export function view(r: Row, calendarOn: boolean) {
  const wanted = inCalendar(r);
  return {
    id: r.id, version: r.version, batch: r.batch_id, origin: r.origin, ...snapshot(r), done: !!r.done, deleted: !!r.deleted,
    calendar: !calendarOn || !wanted ? '' : r.synced >= r.version && r.gcal_id ? 'ok' : 'pending',
  };
}
export const inCalendar = (r: Pick<Row, 'deleted' | 'time' | 'origin' | 'allday'>) => !r.deleted && (r.time !== '' || r.origin === 'calendar' || !!r.allday);
