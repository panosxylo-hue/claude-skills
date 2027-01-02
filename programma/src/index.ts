import { z } from 'zod';
import { readMessage } from '../public/parser.js';
import { ask, askClaude, providers, transcribe, type Provider } from './ai';
import { whoIs } from './auth';
import { calendarOn, pull, pushPending } from './calendar';
import { todayInAthens } from './clock';
import { batchRows, changeEntry, claim, createEntries, fieldsSchema, getEntry, hasIntake, history, intakeText, isId, listDeleted, listEntries, listOlder, refund, release, revisionData, spend, undoBatch, used, view } from './db';
import { okEndpoint, publicKey, sendDue } from './push';
import { serve } from './static';
import { Problem, type Env, type Fields, type Origin, type Role, type Row } from './types';

const SAFE: Record<string, string> = {
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex, nofollow',
  'permissions-policy': 'camera=(self), microphone=(self), geolocation=()', 'strict-transport-security': 'max-age=31536000',
};
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { ...SAFE, 'cache-control': 'no-store' } });
const photoLimit = (env: Env) => Math.max(0, Number(env.PHOTO_DAILY_LIMIT ?? 10) || 0);
const VOICE_LIMIT = 60, ASK_LIMIT = 30;

async function body<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  let data: unknown;
  try { data = await request.json(); } catch { throw new Problem(400, 'Κάτι πήγε στραβά στην αποστολή.'); }
  const p = schema.safeParse(data);
  if (!p.success) throw new Problem(400, p.error.issues[0]?.message ?? 'Κάτι λείπει.');
  return p.data;
}
async function bytes(request: Request, max: number): Promise<ArrayBuffer> {
  if (Number(request.headers.get('content-length') ?? 0) > max) throw new Problem(413, 'Το αρχείο είναι πολύ μεγάλο.');
  const b = await request.arrayBuffer();
  if (b.byteLength > max) throw new Problem(413, 'Το αρχείο είναι πολύ μεγάλο.');
  if (b.byteLength < 100) throw new Problem(400, 'Το αρχείο ήρθε άδειο.');
  return b;
}
const requestId = (v: unknown): string => { if (!isId(v)) throw new Problem(400, 'Κάτι πήγε στραβά στην αποστολή.'); return v; };
const ownerOnly = (role: Role) => { if (role !== 'owner') throw new Problem(403, 'Αυτό το κάνει μόνο ο διαχειριστής.'); };

/** Περνά στο ημερολόγιο πριν απαντήσει, ώστε το «Μπήκε στο Calendar» να είναι αλήθεια. Αν αργήσει, συνεχίζει μόνο του. */
async function settle(env: Env, ctx: ExecutionContext, ids: string[]): Promise<void> {
  if (!calendarOn(env) || !ids.length) return;
  const job = pushPending(env, ids).catch((e) => console.error('calendar', String(e)));
  ctx.waitUntil(job);
  await Promise.race([job, new Promise((r) => setTimeout(r, 4000))]);
}
async function shown(env: Env, ctx: ExecutionContext, row: Row) {
  await settle(env, ctx, [row.id]);
  return view((await getEntry(env, row.id)) ?? row, calendarOn(env));
}
async function add(env: Env, ctx: ExecutionContext, items: Fields[], meta: { batch: string; origin: Origin; text: string; by: Role }) {
  const rows = await createEntries(env, items, meta);
  await settle(env, ctx, rows.map((r) => r.id));
  return (await batchRows(env, meta.batch)).map((r) => view(r, calendarOn(env)));
}
/** Το ίδιο αίτημα ξανά: απαντά με ό,τι έχει ήδη περάσει, χωρίς δεύτερη χρέωση. */
async function already(env: Env, batch: string) {
  if (!(await hasIntake(env, batch))) return null;
  return { batch, text: await intakeText(env, batch), entries: (await batchRows(env, batch)).map((r) => view(r, calendarOn(env))) };
}

async function api(request: Request, env: Env, ctx: ExecutionContext, role: Role): Promise<Response> {
  const url = new URL(request.url), method = request.method, path = url.pathname.slice(4);
  if (method !== 'GET' && (request.headers.get('x-programma') !== '1' || (request.headers.get('origin') ?? url.origin) !== url.origin)) throw new Problem(403, 'Το αίτημα δεν ήρθε από το site.');
  const today = todayInAthens();

  if (method === 'GET' && path === '/me') {
    const limit = photoLimit(env);
    return reply({
      role, today, calendar: calendarOn(env), push: await publicKey(env),
      ask: role === 'owner' ? providers(env) : [],
      photo: role === 'owner' && !!env.ANTHROPIC_API_KEY, photosLeft: role === 'owner' ? Math.max(0, limit - (await used(env, 'photo'))) : 0,
    });
  }
  if (method === 'GET' && path === '/entries') return reply({ today, entries: (await listEntries(env)).map((r) => view(r, calendarOn(env))) });

  if (method === 'GET' && (path === '/deleted' || path === '/older')) {
    const { rows, next } = await (path === '/deleted' ? listDeleted : listOlder)(env, url.searchParams.get('after'));
    return reply({ entries: rows.map((r) => view(r, calendarOn(env))), next });
  }

  if (method === 'POST' && path === '/entries') {
    const b = await body(request, z.object({ id: z.string(), origin: z.enum(['text', 'form', 'voice', 'photo']), text: z.string().max(8000).default(''), items: z.array(fieldsSchema).min(1, 'Γράψε κάτι πρώτα.').max(30) }));
    return reply({ batch: requestId(b.id), entries: await add(env, ctx, b.items, { batch: b.id, origin: b.origin, text: b.text, by: role }) }, 201);
  }

  if (method === 'POST' && path === '/photo') {
    ownerOnly(role);
    const batch = requestId(url.searchParams.get('id'));
    const before = await already(env, batch);
    if (before) return reply({ ...before, unsure: {} });
    const type = request.headers.get('content-type') ?? '';
    if (type !== 'image/jpeg' && type !== 'image/png' && type !== 'image/webp') throw new Problem(415, 'Αυτό δεν είναι φωτογραφία.');
    if (!env.ANTHROPIC_API_KEY) throw new Problem(503, 'Το Claude δεν έχει συνδεθεί ακόμη.');
    const image = await bytes(request, 3_000_000);
    if (!(await claim(env, batch))) {
      // Η ίδια φωτογραφία διαβάζεται ήδη (έπεσε το σήμα, κλείδωσε το κινητό): περιμένει εκείνη την απάντηση αντί να πληρώσει δεύτερη.
      for (let i = 0; i < 12; i++) {
        await new Promise((ok) => setTimeout(ok, env.PHOTO_WAIT_MS ? Number(env.PHOTO_WAIT_MS) : 2000));
        const ready = await already(env, batch);
        if (ready) return reply({ ...ready, unsure: {} });
      }
      throw new Problem(409, 'Διαβάζεται ακόμη. Πάτα «Ξανά» σε μισό λεπτό.');
    }
    const left = await spend(env, 'photo', photoLimit(env));
    if (left === null) { await release(env, batch); throw new Problem(429, `Έφτασες τις ${photoLimit(env)} φωτογραφίες για σήμερα. Γράψ’ το και συνεχίζεις αύριο.`); }
    const job = (async () => {
      try {
        const read = await askClaude(env, { image, mediaType: type }, today);
        // Γράφεται και όταν δεν βρέθηκε τίποτα, ώστε η ίδια φωτογραφία να μη χρεωθεί ξανά.
        const entries = await add(env, ctx, read.items, { batch, origin: 'photo', text: read.transcript, by: role });
        const unsure: Record<string, string> = {};
        for (const e of entries) { const hit = read.items.find((x) => x.unsure && x.title === e.title && x.date === e.date && x.time === e.time); if (hit) unsure[e.id] = hit.unsure; }
        return { batch, text: read.transcript, entries, unsure, photosLeft: left };
      } catch (e) {
        if (e instanceof Problem && !e.billed) await refund(env, 'photo');
        throw e;
      } finally { await release(env, batch); }
    })();
    // Αν φύγει το κινητό, το Cloudflare αφήνει άλλα 30 δευτερόλεπτα περίπου. Συνήθως φτάνουν, αλλά δεν είναι εγγύηση.
    ctx.waitUntil(job.catch(() => {}));
    return reply(await job);
  }

  if (method === 'POST' && path === '/voice') {
    const batch = requestId(url.searchParams.get('id'));
    const before = await already(env, batch);
    if (before) return reply(before);
    if (request.headers.get('content-type') !== 'audio/wav') throw new Problem(415, 'Η ηχογράφηση δεν διαβάζεται.');
    const wav = await bytes(request, 4_000_000);
    if ((await spend(env, 'voice', VOICE_LIMIT)) === null) throw new Problem(429, 'Αρκετές ηχογραφήσεις για σήμερα. Γράψ’ το και συνεχίζεις αύριο.');
    const job = (async () => {
      const text = await transcribe(env, wav);
      const items = readMessage(text, today) as Fields[];
      return { batch, text, entries: await add(env, ctx, items.map((x) => fieldsSchema.parse(x)), { batch, origin: 'voice', text, by: role }) };
    })();
    ctx.waitUntil(job.catch(() => {}));
    return reply(await job);
  }

  if (method === 'POST' && path === '/ask') {
    ownerOnly(role);
    const b = await body(request, z.object({ who: z.enum(['claude', 'openai', 'gemini']), text: z.string().trim().min(2, 'Γράψε κάτι πρώτα.').max(8000) }));
    if (!providers(env).includes(b.who as Provider)) throw new Problem(503, 'Δεν έχει συνδεθεί ακόμη.');
    if ((await spend(env, 'ask', ASK_LIMIT)) === null) throw new Problem(429, 'Αρκετές ερωτήσεις για σήμερα.');
    const r = await ask(env, b.who as Provider, b.text, today).catch(async (e) => { if (e instanceof Problem && !e.billed) await refund(env, 'ask'); throw e; });
    return reply({ items: r.items });
  }

  const undo = path.match(/^\/batches\/([0-9a-f]{32})$/);
  if (undo && method === 'DELETE') { const ids = await undoBatch(env, undo[1]!, role); await settle(env, ctx, ids); return reply({ removed: ids }); }

  const one = path.match(/^\/entries\/([0-9a-f]{32})(?:\/(history|done|restore))?$/);
  if (one) {
    const id = one[1]!, what = one[2];
    const version = z.number().int().positive();
    if (method === 'GET' && what === 'history') return reply({ history: await history(env, id) });
    if (method === 'PUT' && !what) {
      const b = await body(request, z.object({ version, fields: fieldsSchema }));
      return reply({ entry: await shown(env, ctx, await changeEntry(env, id, b.version, { action: 'edit', patch: { ...b.fields, deleted: 0 }, by: role })) });
    }
    if (method === 'POST' && what === 'done') {
      const b = await body(request, z.object({ version, done: z.boolean() }));
      return reply({ entry: await shown(env, ctx, await changeEntry(env, id, b.version, { action: b.done ? 'done' : 'undone', patch: { done: b.done ? 1 : 0 }, by: role })) });
    }
    if (method === 'POST' && what === 'restore') {
      const b = await body(request, z.object({ version, to: version }));
      return reply({ entry: await shown(env, ctx, await changeEntry(env, id, b.version, { action: 'restore', patch: await revisionData(env, id, b.to), by: role })) });
    }
    if (method === 'DELETE' && !what) {
      const v = Number(url.searchParams.get('version'));
      return reply({ entry: await shown(env, ctx, await changeEntry(env, id, v, { action: 'delete', patch: { deleted: 1 }, by: role })) });
    }
  }

  if (path === '/devices' && method === 'POST') {
    const b = await body(request, z.object({ endpoint: z.string().max(1000), keys: z.object({ p256dh: z.string().regex(/^[\w-]{80,100}=*$/), auth: z.string().regex(/^[\w-]{16,40}=*$/) }) }));
    if (!okEndpoint(b.endpoint)) throw new Problem(400, 'Αυτή η συσκευή δεν υποστηρίζει ειδοποιήσεις.');
    await env.DB.prepare('INSERT INTO devices (endpoint, p256dh, auth, by, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, by = excluded.by').bind(b.endpoint, b.keys.p256dh, b.keys.auth, role, new Date().toISOString()).run();
    return reply({ ok: true });
  }
  if (path === '/devices' && method === 'DELETE') {
    const b = await body(request, z.object({ endpoint: z.string().max(1000) }));
    await env.DB.prepare('DELETE FROM devices WHERE endpoint = ?').bind(b.endpoint).run();
    return reply({ ok: true });
  }
  throw new Problem(404, 'Δεν υπάρχει αυτή η σελίδα.');
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const isApi = new URL(request.url).pathname.startsWith('/api/');
    try {
      const role = await whoIs(request, env);
      if (isApi) return await api(request, env, ctx, role);
      const r = serve(request);
      const headers = new Headers(r.headers);
      for (const [k, v] of Object.entries(SAFE)) headers.set(k, v);
      return new Response(r.body, { status: r.status, headers });
    } catch (e) {
      const p = e instanceof Problem ? e : new Problem(500, 'Κάτι πήγε στραβά. Δοκίμασε ξανά.');
      if (!(e instanceof Problem)) console.error(e);
      if (isApi) return reply({ error: p.message, ...p.extra }, p.status);
      return new Response(p.message, { status: p.status, headers: { ...SAFE, 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
    }
  },
  async scheduled(event, env, ctx): Promise<void> {
    const at = new Date(event.scheduledTime);
    const safe = (name: string, job: Promise<unknown>) => job.catch((e) => console.error(name, String(e)));
    ctx.waitUntil(safe('reminders', sendDue(env, at)));
    ctx.waitUntil(safe('calendar push', pushPending(env)).then(() => (at.getUTCMinutes() % 5 === 0 ? safe('calendar pull', pull(env)) : undefined)));
  },
} satisfies ExportedHandler<Env>;
