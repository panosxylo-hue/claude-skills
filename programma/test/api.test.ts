import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { env as raw } from 'cloudflare:workers';
import { exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import worker from '../src/index';
import { okEndpoint, sendDue } from '../src/push';
import { pull, pushPending } from '../src/calendar';
import { athens, remindAt } from '../src/clock';
import { addDays } from '../public/parser.js';

const base = raw as any;
let env: any, priv: CryptoKey, jwk: JWK, saKey: string;
const today = athens().slice(0, 10), tomorrow = addDays(today, 1);
const id = () => crypto.randomUUID().replaceAll('-', '');

/** Ψεύτικο δίκτυο: ό,τι δεν έχει δηλωθεί, αποτυγχάνει. */
let net: (url: URL, init: RequestInit & { json?: any }) => Response | Promise<Response> | undefined;
beforeAll(async () => {
  const k = await generateKeyPair('RS256', { extractable: true });
  priv = k.privateKey; jwk = { ...(await exportJWK(k.publicKey)), kid: 'k', alg: 'RS256' };
  const pk = Buffer.from((await crypto.subtle.exportKey('pkcs8', k.privateKey)) as ArrayBuffer).toString('base64');
  saKey = `-----BEGIN PRIVATE KEY-----\n${pk.match(/.{1,64}/g)!.join('\n')}\n-----END PRIVATE KEY-----\n`;
  env = { ...base, DB: base.DB, AI: { run: vi.fn() } };
});
const stub = (fn: typeof net = () => undefined) => {
  net = fn;
  vi.stubGlobal('fetch', async (input: any, init: any = {}) => {
    const req = new Request(input, init), url = new URL(req.url);
    if (url.pathname === '/cdn-cgi/access/certs') return Response.json({ keys: [jwk] });
    const text = ['GET', 'HEAD'].includes(req.method) ? '' : await req.clone().text();
    let json; try { json = JSON.parse(text); } catch {}
    const r = await net(url, { method: req.method, headers: req.headers, json });
    if (!r) throw new Error('απρόσμενο αίτημα ' + req.method + ' ' + url);
    return r;
  });
};
afterEach(() => vi.unstubAllGlobals());
const jwt = (email: string, over: any = {}) => new SignJWT({ email }).setProtectedHeader({ alg: 'RS256', kid: 'k' }).setIssuer(over.iss ?? 'https://test.cloudflareaccess.com').setAudience(over.aud ?? 'aud-test').setIssuedAt().setExpirationTime(over.exp ?? '5m').sign(priv);
async function call(who: string | null, method: string, path: string, body?: any, extra: any = {}) {
  const headers: any = { 'x-programma': '1', ...(extra.headers ?? {}) };
  if (who) headers['Cf-Access-Jwt-Assertion'] = extra.token ?? (await jwt(who === 'owner' ? 'Owner@Example.com' : who === 'mama' ? 'mama@example.com' : who));
  const isRaw = body instanceof Uint8Array;
  if (body && !isRaw) headers['content-type'] = 'application/json';
  const ctx = createExecutionContext();
  const r = await worker.fetch!(new Request('https://p.example' + path, { method, headers, body: body ? (isRaw ? body : JSON.stringify(body)) : undefined }) as any, extra.env ?? env, ctx);
  await waitOnExecutionContext(ctx);
  const t = await r.text(); let j: any = t; try { j = JSON.parse(t); } catch {}
  return { status: r.status, j, headers: r.headers };
}
const item = (o: any = {}) => ({ type: 'appt', title: 'Οδοντίατρος', date: tomorrow, time: '10:00', place: 'Κολωνάκι', phone: '', notes: '', ...o });
const make = async (items = [item()], who = 'owner') => (await call(who, 'POST', '/api/entries', { id: id(), origin: 'text', text: 'μήνυμα', items })).j.entries;

describe('είσοδος', () => {
  it('κλειστό χωρίς ταυτότητα, με ξένο email, με λάθος υπογραφή ή χωρίς ρύθμιση', async () => {
    stub();
    expect((await call(null, 'GET', '/')).status).toBe(401);
    expect((await call(null, 'GET', '/api/entries')).status).toBe(401);
    expect((await call('stranger@example.com', 'GET', '/api/entries')).status).toBe(403);
    expect((await call('owner', 'GET', '/api/me', undefined, { token: await jwt('owner@example.com', { aud: 'άλλο' }) })).status).toBe(401);
    expect((await call('owner', 'GET', '/api/me', undefined, { token: await jwt('owner@example.com', { iss: 'https://evil.cloudflareaccess.com' }) })).status).toBe(401);
    expect((await call('owner', 'GET', '/api/me', undefined, { token: await jwt('owner@example.com', { exp: '-1m' }) })).status).toBe(401);
    expect((await call('owner', 'GET', '/', undefined, { env: { ...env, ACCESS_AUD: undefined } })).status).toBe(503);
    expect((await call(null, 'GET', '/api/me', undefined, { env: { ...env, DEV_EMAIL: 'owner@example.com' } })).status).toBe(401);
  });
  it('η μαμά γράφει και μιλά, αλλά δεν ξοδεύει Claude', async () => {
    stub();
    const e = { ...env, ANTHROPIC_API_KEY: 'x' };
    expect((await call('mama', 'GET', '/api/me', undefined, { env: e })).j).toMatchObject({ role: 'member', photo: false, ask: [] });
    expect((await call('mama', 'POST', `/api/photo?id=${id()}`, new Uint8Array(500), { env: e, headers: { 'content-type': 'image/jpeg' } })).status).toBe(403);
    expect((await call('mama', 'POST', '/api/ask', { who: 'claude', text: 'αύριο' }, { env: e })).status).toBe(403);
    expect((await make([item()], 'mama')).length).toBe(1);
  });
  it('αρνείται αιτήματα από άλλο site', async () => {
    stub();
    const b = { id: id(), origin: 'text', items: [item()] };
    expect((await call('owner', 'POST', '/api/entries', b, { headers: { 'x-programma': '' } })).status).toBe(403);
    expect((await call('owner', 'POST', '/api/entries', b, { headers: { origin: 'https://evil.example' } })).status).toBe(403);
  });
});

describe('καταχωρίσεις και ιστορικό', () => {
  it('κρατά κάθε προηγούμενη μορφή και επαναφέρει', async () => {
    stub();
    const [a] = await make();
    const b = (await call('mama', 'PUT', `/api/entries/${a.id}`, { version: 1, fields: item({ time: '11:30', title: 'Οδοντίατρος Παπάς' }) })).j.entry;
    expect(b).toMatchObject({ version: 2, time: '11:30' });
    const c = (await call('owner', 'DELETE', `/api/entries/${a.id}?version=2`)).j.entry;
    expect(c.deleted).toBe(true);
    expect((await call('owner', 'GET', '/api/entries')).j.entries).toEqual([]);
    expect((await call('mama', 'GET', '/api/deleted')).j.entries.map((x: any) => x.id)).toEqual([a.id]);
    const h = (await call('owner', 'GET', `/api/entries/${a.id}/history`)).j.history;
    expect(h.map((x: any) => [x.version, x.action, x.by, x.data.time])).toEqual([[3, 'delete', 'owner', '11:30'], [2, 'edit', 'member', '11:30'], [1, 'create', 'owner', '10:00']]);
    const d = (await call('owner', 'POST', `/api/entries/${a.id}/restore`, { version: 3, to: 1 })).j.entry;
    expect(d).toMatchObject({ version: 4, time: '10:00', title: 'Οδοντίατρος', deleted: false });
  });
  it('το ιστορικό δεν σβήνεται ούτε αλλάζει στη βάση', async () => {
    stub(); await make();
    await expect(env.DB.prepare('DELETE FROM revisions').run()).rejects.toThrow();
    await expect(env.DB.prepare("UPDATE revisions SET data = ''").run()).rejects.toThrow();
  });
  it('δύο κινητά μαζί: το δεύτερο παίρνει 409 και τίποτα δεν χάνεται', async () => {
    stub();
    const [a] = await make();
    const two = await Promise.all(['12:00', '13:00'].map((time) => call('owner', 'PUT', `/api/entries/${a.id}`, { version: 1, fields: item({ time }) })));
    expect(two.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await call('owner', 'GET', `/api/entries/${a.id}/history`)).j.history.length).toBe(2);
  });
  it('το ίδιο αίτημα δύο φορές δεν διπλασιάζει', async () => {
    stub();
    const b = { id: id(), origin: 'text', text: '', items: [item(), item({ title: 'Λαϊκή', time: '' })] };
    const [x, y] = [await call('owner', 'POST', '/api/entries', b), await call('owner', 'POST', '/api/entries', b)];
    expect(y.j.entries).toEqual(x.j.entries);
    expect((await call('owner', 'GET', '/api/entries')).j.entries.length).toBe(2);
    expect((await call('owner', 'DELETE', `/api/batches/${b.id}`)).j.removed.length).toBe(2);
    expect((await call('owner', 'GET', '/api/entries')).j.entries.length).toBe(0);
  });
  it('η ίδια αλλαγή ξανά, επειδή χάθηκε η απάντηση, δεν είναι σύγκρουση', async () => {
    stub();
    const [a] = await make(), put = () => call('owner', 'PUT', `/api/entries/${a.id}`, { version: 1, fields: item({ time: '12:00' }) });
    expect([(await put()).j.entry.version, (await put()).j.entry.version]).toEqual([2, 2]);
    const c = await call('owner', 'PUT', `/api/entries/${a.id}`, { version: 1, fields: item({ time: '13:00' }) });
    expect([c.status, c.j.entry.version]).toEqual([409, 2]);
  });
  it('τα παλιότερα και όλα τα διαγραμμένα βρίσκονται, σελίδα σελίδα', async () => {
    stub();
    const old = Array.from({ length: 130 }, (_, i) => item({ title: 'Π' + i, date: addDays(today, -40 - (i % 7)), type: 'task', time: i % 2 ? '09:00' : '' }));
    for (let i = 0; i < 130; i += 30) await make(old.slice(i, i + 30));
    const all = async (path: string) => { const out: any[] = []; let next = ''; do { const j = (await call('mama', 'GET', `/api/${path}?after=${encodeURIComponent(next)}`)).j; out.push(...j.entries); next = j.next; } while (next); return out; };
    expect((await call('owner', 'GET', '/api/entries')).j.entries).toEqual([]);
    const o = await all('older');
    expect([o.length, new Set(o.map((x) => x.id)).size, o[0].date, o.at(-1).date]).toEqual([130, 130, addDays(today, -40), addDays(today, -46)]);
    for (const b of new Set(o.map((x) => x.batch))) await call('owner', 'DELETE', `/api/batches/${b}`);
    const d = await all('deleted');
    expect([d.length, new Set(d.map((x) => x.id)).size, (await all('older')).length]).toEqual([130, 130, 0]);
  });
  it('30 μαζί, και απορρίπτει άκυρα', async () => {
    stub();
    expect((await make(Array.from({ length: 30 }, (_, i) => item({ title: 'Α' + i })))).length).toBe(30);
    for (const bad of [item({ title: ' ' }), item({ date: '2027-02-30' }), item({ time: '25:00' }), item({ type: 'x' })]) expect((await call('owner', 'POST', '/api/entries', { id: id(), origin: 'text', items: [bad] })).status).toBe(400);
  });
});

const claude = (items: any[], over: any = {}) => Response.json({ id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-6', stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'text', text: JSON.stringify({ transcript: 'Αύριο 11 ΚΕΠ', items }) }], ...over });
const photo = (e: any, bid = id()) => call('owner', 'POST', `/api/photo?id=${bid}`, new Uint8Array(500).fill(7), { env: e, headers: { 'content-type': 'image/jpeg' } });
describe('φωτογραφία με Claude', () => {
  const read = { type: 'appt', title: 'ΚΕΠ', date: tomorrow, time: '11:00', place: 'Πατησίων 42', phone: '', notes: '', unsure: 'ο αριθμός 42' };
  it('περνά κατευθείαν, με Opus και σημείωση για ό,τι δεν είναι σίγουρο', async () => {
    let sent: any; stub((u, i) => { if (u.host === 'api.anthropic.com') { sent = i.json; return claude([read, { ...read, title: 'Λάθος ώρα', time: '27:99', unsure: '' }]); } });
    const bid = id(), e = { ...env, ANTHROPIC_API_KEY: 'x' };
    const r = await photo(e, bid);
    expect(r.status).toBe(200);
    expect(sent.model).toBe('claude-opus-5-6');
    expect(sent.messages[0].content[0].source.media_type).toBe('image/jpeg');
    expect(r.j.entries.map((x: any) => [x.title, x.time])).toEqual([['ΚΕΠ', '11:00'], ['Λάθος ώρα', '']]);
    expect(Object.values(r.j.unsure)).toEqual(['ο αριθμός 42', 'η ώρα']);
    stub(); // δεύτερη αποστολή του ίδιου: καμία νέα κλήση στο Claude
    expect((await photo(e, bid)).j.entries.length).toBe(2);
  });
  it('σταματά στο ημερήσιο όριο και δεν χρεώνει τις αποτυχίες στο όριο', async () => {
    const e = { ...env, ANTHROPIC_API_KEY: 'x', PHOTO_DAILY_LIMIT: '2' };
    stub((u) => (u.host === 'api.anthropic.com' ? Response.json({ type: 'error', error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the Anthropic API.' } }, { status: 400 }) : undefined));
    const f = await photo(e); expect([f.status, f.j.error]).toEqual([502, 'Τελείωσαν τα credits του Claude για αυτόν τον μήνα.']);
    stub((u) => (u.host === 'api.anthropic.com' ? claude([read]) : undefined));
    expect([(await photo(e)).status, (await photo(e)).status, (await photo(e)).status]).toEqual([200, 200, 429]);
  });
  it('άρνηση ή κομμένη απάντηση γίνεται καθαρό μήνυμα', async () => {
    const e = { ...env, ANTHROPIC_API_KEY: 'x' };
    for (const stop_reason of ['refusal', 'schema_enforcement_failed', 'max_tokens']) {
      stub((u) => (u.host === 'api.anthropic.com' ? claude([], { stop_reason, content: [] }) : undefined));
      expect((await photo(e)).status).toBe(502);
    }
    expect((await call('owner', 'GET', '/api/entries')).j.entries).toEqual([]);
  });
});

describe('φωτογραφία: καμία διπλή χρέωση', () => {
  const read = { type: 'task', title: 'Λαϊκή', date: tomorrow, time: '', place: '', phone: '', notes: '', unsure: '' };
  const left = async (e: any) => (await call('owner', 'GET', '/api/me', undefined, { env: e })).j.photosLeft;
  it('το ίδιο αίτημα όσο διαβάζεται, ή όταν δεν βρέθηκε τίποτα, πληρώνεται μία φορά', async () => {
    const e = { ...env, ANTHROPIC_API_KEY: 'x', PHOTO_WAIT_MS: '60' }; let calls = 0;
    stub(async (u) => { if (u.host !== 'api.anthropic.com') return undefined as any; calls++; await new Promise((ok) => setTimeout(ok, 200)); return claude([read]); });
    const bid = id(), two = await Promise.all([photo(e, bid), photo(e, bid)]);
    expect([calls, two.map((x) => [x.status, x.j.entries.length]), await left(e)]).toEqual([1, [[200, 1], [200, 1]], 9]);
    const none = id(); stub((u) => { if (u.host === 'api.anthropic.com') { calls++; return claude([]); } });
    expect([(await photo(e, none)).j.entries, (await photo(e, none)).j.entries, calls]).toEqual([[], [], 2]);
  });
  it('ό,τι χρεώθηκε μετράει στο όριο, ακόμη κι αν απέτυχε', async () => {
    const e = { ...env, ANTHROPIC_API_KEY: 'x', PHOTO_DAILY_LIMIT: '2' }; let calls = 0;
    stub((u) => { if (u.host === 'api.anthropic.com') { calls++; return claude([], { stop_reason: 'max_tokens', content: [] }); } });
    const bid = id();
    expect([(await photo(e, bid)).status, (await photo(e, bid)).status, (await photo(e, bid)).status, calls]).toEqual([502, 502, 429, 2]);
  });
  it('πτώση του Claude δεν μετράει και δεν ξαναδοκιμάζει μόνη της', async () => {
    const e = { ...env, ANTHROPIC_API_KEY: 'x' }; let calls = 0;
    stub((u) => { if (u.host === 'api.anthropic.com') { calls++; return Response.json({ type: 'error', error: { type: 'overloaded_error', message: 'x' } }, { status: 529 }); } });
    expect([(await photo(e)).status, calls, await left(e)]).toEqual([503, 1, 10]);
  });
});

describe('φωνή', () => {
  const say = (text: string, who = 'mama') => { env.AI.run = vi.fn(async () => ({ text })); return call(who, 'POST', `/api/voice?id=${id()}`, new Uint8Array(2000), { headers: { 'content-type': 'audio/wav' } }); };
  it('περνά αυτό που είπε η μαμά χωρίς καμία κλήση σε πληρωμένο AI', async () => {
    stub();
    const r = await say('Έχω αύριο δώδεκα η ώρα ραντεβού με τον κύριο Νίκο στο Σύνταγμα.');
    expect(r.j.entries[0]).toMatchObject({ title: 'Ραντεβού με τον κύριο Νίκο', time: '12:00', date: tomorrow, place: 'Σύνταγμα', origin: 'voice' });
  });
  it('η σιωπή δεν γίνεται καταχώριση, ούτε αν επαναλάβει τις λέξεις-βοήθεια', async () => {
    stub(); expect((await say('Υπότιτλοι AUTHORWAVE')).j.entries).toEqual([]);
    const hint = (env.AI.run.mock.calls[0] as any)[1].initial_prompt;
    for (const t of [hint, hint + ' ' + hint, hint.split(', ').slice(2, 5).join(', ')]) expect((await say(t)).j.entries).toEqual([]);
    expect((await say('Αύριο κομμωτήριο')).j.entries.length).toBe(1);
  });
});

describe('Google Calendar', () => {
  const events = new Map<string, any>(); let n = 0, down = false, lost = false, sent: string[] = [], whileListing: (() => Promise<unknown>) | null = null;
  const g = async (u: URL, i: any): Promise<any> => {
    if (u.host === 'www.googleapis.com' && i.method !== 'GET') sent.push(i.method);
    if (down) return new Response('', { status: 500 });
    if (u.host === 'oauth2.googleapis.com') return Response.json({ access_token: 't', expires_in: 3600 });
    if (u.host !== 'www.googleapis.com') return;
    const eid = u.pathname.split('/events')[1]!.slice(1), put = (k: string, v: any) => { const e = { ...events.get(k), ...v, id: k, etag: 'e' + ++n }; events.set(k, e); return Response.json(e); };
    if (i.method === 'GET' && !eid) { const items = structuredClone([...events.values()].filter((e) => !e.hidden)), f = whileListing; whileListing = null; await f?.(); return Response.json({ items }); }
    if (i.method === 'GET') return eid ? (events.has(eid) ? Response.json(events.get(eid)) : new Response('', { status: 404 })) : undefined;
    if (i.method === 'POST' && lost) { lost = false; put(i.json.id, i.json); throw new Error('χάθηκε η απάντηση'); }
    if (i.method === 'POST') return events.has(i.json.id) ? new Response('', { status: 409 }) : put(i.json.id, i.json);
    if (i.method === 'PATCH') return events.has(eid) ? put(eid, i.json) : new Response('', { status: 404 });
    if (i.method === 'DELETE') { put(eid, { status: 'cancelled' }); return new Response(null, { status: 204 }); }
  };
  const on = () => { events.clear(); down = lost = false; whileListing = null; sent = []; stub(g); return { ...env, GOOGLE_CALENDAR_ID: 'c@group.calendar.google.com', GOOGLE_SERVICE_ACCOUNT: JSON.stringify({ client_email: 'sa@x.iam.gserviceaccount.com', private_key: saKey }) }; };
  const post = async (e: any, items: any[]) => (await call('owner', 'POST', '/api/entries', { id: id(), origin: 'text', items }, { env: e })).j.entries;
  const list = async (e: any) => (await call('owner', 'GET', '/api/entries', undefined, { env: e })).j.entries;

  it('μόνο ό,τι έχει ώρα πάει στο ημερολόγιο, αλλάζει και σβήνεται εκεί', async () => {
    const e = on();
    const [a, b] = await post(e, [item({ phone: '210 000 0000', notes: 'χαρτιά', time: '23:30' }), item({ title: 'Λαϊκή', time: '', type: 'task' })]);
    expect([a.calendar, b.calendar]).toEqual(['ok', '']);
    expect(events.size).toBe(1);
    expect(events.get(a.id)).toMatchObject({ summary: 'Οδοντίατρος', location: 'Κολωνάκι', description: 'Τηλ: 210 000 0000\nχαρτιά', start: { dateTime: `${tomorrow}T23:30:00`, timeZone: 'Europe/Athens' }, end: { dateTime: `${addDays(tomorrow, 1)}T00:30:00` } });
    const c = (await call('owner', 'DELETE', `/api/entries/${a.id}?version=1`, undefined, { env: e })).j.entry;
    expect(events.get(a.id).status).toBe('cancelled');
    const d = (await call('owner', 'POST', `/api/entries/${a.id}/restore`, { version: c.version, to: 1 }, { env: e })).j.entry;
    expect([d.calendar, events.get(a.id).status]).toEqual(['ok', 'confirmed']);
  });
  it('αν πέσει η Google, λέει ότι εκκρεμεί και το περνά αργότερα', async () => {
    const e = on(); down = true;
    const [a] = await post(e, [item()]);
    expect(a.calendar).toBe('pending');
    down = false; await pushPending(e);
    expect((await list(e))[0].calendar).toBe('ok');
  });
  it('φέρνει αλλαγές και νέα από το ημερολόγιο, μία φορά', async () => {
    const e = on();
    const [a] = await post(e, [item()]);
    events.set(a.id, { ...events.get(a.id), etag: 'x1', start: { dateTime: new Date(`${tomorrow}T12:15:00Z`).toISOString() }, end: { dateTime: new Date(`${tomorrow}T13:00:00Z`).toISOString() } });
    events.set('ext1', { id: 'ext1', etag: 'x2', status: 'confirmed', summary: 'Κομμωτήριο', start: { date: tomorrow }, end: { date: addDays(tomorrow, 1) } });
    await pull(e); await pull(e);
    const now = await list(e);
    expect(now.length).toBe(2);
    const moved = now.find((x: any) => x.id === a.id);
    expect(moved).toMatchObject({ version: 2, minutes: 45, calendar: 'ok', time: athens(new Date(`${tomorrow}T12:15:00Z`)).slice(11) });
    expect(now.find((x: any) => x.title === 'Κομμωτήριο')).toMatchObject({ origin: 'calendar', time: '', calendar: 'ok' });
    events.set('ext1', { ...events.get('ext1'), status: 'cancelled', etag: 'x3' });
    await pull(e);
    expect((await list(e)).length).toBe(1);
    expect((await call('owner', 'GET', `/api/entries/${now.find((x: any) => x.title === 'Κομμωτήριο').id}/history`, undefined, { env: e })).j.history[0]).toMatchObject({ action: 'calendar', by: 'calendar' });
  });
  it('η δική μας αλλαγή που εκκρεμεί δεν χάνεται από το pull', async () => {
    const e = on();
    const [a] = await post(e, [item()]);
    down = true; await call('owner', 'PUT', `/api/entries/${a.id}`, { version: 1, fields: item({ title: 'Νέο' }) }, { env: e }); down = false;
    events.set(a.id, { ...events.get(a.id), etag: 'zz', summary: 'Παλιό' });
    await pull(e); await pushPending(e);
    expect([(await list(e))[0].title, events.get(a.id).summary]).toEqual(['Νέο', 'Νέο']);
  });
  const edit = (e: any, x: any, o: any) => call('owner', 'PUT', `/api/entries/${x.id}`, { version: x.version, fields: item(o) }, { env: e });
  const del = (e: any, x: any) => call('owner', 'DELETE', `/api/entries/${x.id}?version=${x.version}`, undefined, { env: e });
  const tickOff = (e: any, x: any) => call('mama', 'POST', `/api/entries/${x.id}/done`, { version: x.version, done: true }, { env: e });
  it('αλλαγή και επαναφορά την ώρα που διαβάζεται η λίστα δεν χάνονται', async () => {
    const e = on();
    const [a, b] = await post(e, [item(), item({ title: 'Τράπεζα' })]);
    const gone = (await del(e, b)).j.entry;
    whileListing = async () => { await edit(e, a, { title: 'ΝΕΟ' }); await call('mama', 'POST', `/api/entries/${b.id}/restore`, { version: gone.version, to: 1 }, { env: e }); };
    await pull(e); await pull(e);
    expect((await list(e)).map((x: any) => x.title).sort()).toEqual(['ΝΕΟ', 'Τράπεζα']);
    events.set('ext', { id: 'ext', etag: 'q', status: 'confirmed', summary: 'Ξένο', start: { date: tomorrow }, end: { date: addDays(tomorrow, 1) } });
    await pull(e);
    const x = (await list(e)).find((y: any) => y.title === 'Ξένο');
    whileListing = () => del(e, x);
    await pull(e); await pull(e);
    expect((await list(e)).length).toBe(2);
  });
  it('αν χαθεί η απάντηση της Google, η διαγραφή σβήνει και το συμβάν', async () => {
    const e = on(); lost = true;
    const [a] = await post(e, [item()]);
    expect([a.calendar, events.get(a.id).status]).toEqual(['pending', 'confirmed']);
    await del(e, a); await pushPending(e);
    expect(events.get(a.id).status).toBe('cancelled');
  });
  it('το «Έγινε» δεν πειράζει το συμβάν, και μια αλλαγή στέλνει μόνο ό,τι άλλαξε', async () => {
    const e = on();
    events.set('trip', { id: 'trip', etag: 't', status: 'confirmed', summary: 'Ταξίδι', description: 'Δες <a href="https://x.example/abc">εδώ</a>', start: { date: tomorrow }, end: { date: addDays(tomorrow, 10) } });
    await pull(e);
    const was = structuredClone(events.get('trip')), d = (await tickOff(e, (await list(e))[0])).j.entry;
    expect([sent, d.calendar, events.get('trip')]).toEqual([[], 'ok', was]);
    await edit(e, d, { type: d.type, title: 'Ταξίδι στη Σύρο', time: '', place: '', notes: d.notes });
    expect(events.get('trip')).toMatchObject({ summary: 'Ταξίδι στη Σύρο', description: was.description, end: was.end });
    const now = (await list(e))[0];
    await edit(e, now, { type: now.type, title: now.title, date: addDays(tomorrow, 2), time: '', place: '', notes: now.notes });
    expect([events.get('trip').start.date, events.get('trip').end.date]).toEqual([addDays(tomorrow, 2), addDays(tomorrow, 12)]);
  });
  it('ραντεβού που έγινε ολοήμερο στο Google μένει εκεί', async () => {
    const e = on();
    const [a] = await post(e, [item()]);
    events.set(a.id, { ...events.get(a.id), etag: 'd', start: { date: tomorrow }, end: { date: addDays(tomorrow, 1) } });
    await pull(e);
    const x = (await list(e))[0];
    expect(x).toMatchObject({ time: '', calendar: 'ok' });
    const y = (await tickOff(e, x)).j.entry;
    await edit(e, y, { title: 'Άλλο', time: '' });
    expect(events.get(a.id)).toMatchObject({ status: 'confirmed', summary: 'Άλλο' });
  });
  it('αν βγάλει κάποιος την ώρα στο site, φεύγει από το Google αλλά μένει στο πρόγραμμα', async () => {
    const e = on();
    const [a] = await post(e, [item()]);
    const b = (await edit(e, a, { time: '' })).j.entry;
    expect([events.get(a.id).status, b.calendar]).toEqual(['cancelled', '']);
    await pull(e);
    expect((await list(e)).length).toBe(1);
    await edit(e, b, { time: '12:00' });
    expect(events.get(a.id).status).toBe('confirmed');
  });
  it('επανάληψη από το Google: χωρίς διπλά, και η διαγραφή σβήνει μόνο τη μία φορά', async () => {
    const e = on();
    const [a] = await post(e, [item()]);
    const start = new Date(`${tomorrow}T09:00:00Z`), stamp = (d: Date) => d.toISOString().replace(/[-:]|\.\d+/g, '');
    const local = athens(start).slice(11), next = new Date(start.getTime() + 7 * 864e5);
    await edit(e, a, { time: local });
    events.set(a.id, { ...events.get(a.id), etag: 'r', hidden: true, recurrence: ['RRULE:FREQ=WEEKLY'], start: { dateTime: start.toISOString() }, end: { dateTime: new Date(+start + 36e5).toISOString() } });
    for (const d of [start, next]) events.set(`${a.id}_${stamp(d)}`, { id: `${a.id}_${stamp(d)}`, recurringEventId: a.id, etag: 'i' + +d, status: 'confirmed', summary: 'Οδοντίατρος', location: 'Κολωνάκι', start: { dateTime: d.toISOString() }, end: { dateTime: new Date(+d + 36e5).toISOString() } });
    // Διαγραφή πριν προλάβει να το μάθει το site: πάλι μόνο η μία φορά.
    const before = structuredClone([...events.entries()]);
    await del(e, { id: a.id, version: 2 });
    expect([events.get(a.id).status, events.get(`${a.id}_${stamp(start)}`).status]).toEqual(['confirmed', 'cancelled']);
    events.clear(); for (const [k, v] of before) events.set(k, v);
    await call('owner', 'POST', `/api/entries/${a.id}/restore`, { version: 3, to: 2 }, { env: e });
    await pull(e); await pull(e);
    const l = await list(e);
    expect(l.map((x: any) => x.date)).toEqual([tomorrow, addDays(tomorrow, 7)]);
    await del(e, l[0]);
    expect([events.get(a.id).status, events.get(`${a.id}_${stamp(start)}`).status, events.get(`${a.id}_${stamp(next)}`).status]).toEqual(['confirmed', 'cancelled', 'confirmed']);
  });
  it('ό,τι σβήστηκε στο Google και επανήλθε από τον κάδο γυρνά και εδώ', async () => {
    const e = on();
    const [a] = await post(e, [item()]), live = events.get(a.id);
    events.set(a.id, { ...live, status: 'cancelled', etag: 'k1' }); await pull(e);
    expect(await list(e)).toEqual([]);
    events.set(a.id, { ...live, etag: 'k2' }); await pull(e); await pull(e);
    expect(await list(e)).toMatchObject([{ id: a.id, calendar: 'ok', version: 3 }]);
  });
  it('σημερινό που πήγε τρεις μήνες μετά φεύγει από σήμερα', async () => {
    const e = on(), far = addDays(today, 90);
    const [a] = await post(e, [item({ date: today, time: '23:50' })]);
    events.set(a.id, { ...events.get(a.id), etag: 'm', hidden: true, start: { dateTime: `${far}T08:00:00Z` }, end: { dateTime: `${far}T09:00:00Z` } });
    await pull(e);
    expect((await list(e))[0].date).toBe(far);
  });
  it('αλλαγή και από τις δύο μεριές: κρατιούνται και οι δύο', async () => {
    const e = on();
    const [a] = await post(e, [item()]);
    events.set(a.id, { ...events.get(a.id), etag: 'w', location: 'Χαλάνδρι', start: { dateTime: `${tomorrow}T10:00:00`, timeZone: 'Europe/Athens' } });
    await edit(e, a, { title: 'Οδοντίατρος Παπάς' });
    expect(events.get(a.id)).toMatchObject({ summary: 'Οδοντίατρος Παπάς', location: 'Χαλάνδρι' });
    // Το ψεύτικο Google κρατά τοπική ώρα. Το πραγματικό απαντά με ζώνη.
    for (const k of ['start', 'end']) events.get(a.id)[k] = { dateTime: new Date(Date.UTC(+tomorrow.slice(0, 4), +tomorrow.slice(5, 7) - 1, +tomorrow.slice(8), k === 'start' ? 8 : 9)).toISOString() };
    await pull(e);
    expect((await list(e))[0]).toMatchObject({ title: 'Οδοντίατρος Παπάς', place: 'Χαλάνδρι' });
  });
  it('ο έλεγχος κάθε λεπτού δεν διαβάζει όλο τον πίνακα', async () => {
    const plan = async (q: string) => (await env.DB.prepare('EXPLAIN QUERY PLAN ' + q).all()).results.map((x: any) => x.detail).join(' | ');
    expect(await plan('SELECT e.*, r.data AS was FROM entries e LEFT JOIN revisions r ON r.entry_id = e.id AND r.version = e.synced WHERE e.synced < e.version ORDER BY e.updated_at LIMIT 12')).toContain('entries_pending');
    expect(await plan("SELECT * FROM entries WHERE remind_at > '1' AND remind_at <= '2' AND remind_at <> '' AND reminded_at <> remind_at AND deleted = 0 AND done = 0 ORDER BY remind_at LIMIT 5")).toContain('entries_remind');
  });
});

describe('υπενθυμίσεις', () => {
  it('υπολογίζει πότε', () => {
    const f = (time: string, reminder: string) => remindAt({ date: '2027-03-01', time, reminder });
    expect([f('00:30', 'h1'), f('10:00', 'h1'), f('10:00', 'morning'), f('07:30', 'morning'), f('', 'morning'), f('', 'h1'), f('10:00', 'at'), f('10:00', 'none')]).toEqual(['2027-02-28T23:30', '2027-03-01T09:00', '2027-03-01T08:00', '2027-03-01T06:30', '2027-03-01T08:00', '', '2027-03-01T10:00', '']);
  });
  it('στέλνει μία φορά, μόνο σε γνωστές υπηρεσίες, και ξεχνά κλειστές συσκευές', async () => {
    const at = new Date(Date.UTC(2027, 2, 1, 7, 0)); // 09:00 στην Ελλάδα
    const ends: string[] = [];
    stub((u) => { ends.push(u.pathname); return new Response('', { status: u.pathname === '/old' ? 410 : 201 }); });
    const k = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
    const keys = { p256dh: Buffer.from((await crypto.subtle.exportKey('raw', k.publicKey)) as ArrayBuffer).toString('base64url'), auth: 'AAAAAAAAAAAAAAAAAAAAAA' };
    for (const p of ['new', 'old']) expect((await call('mama', 'POST', '/api/devices', { endpoint: `https://web.push.apple.com/${p}`, keys })).status).toBe(200);
    expect((await call('mama', 'POST', '/api/devices', { endpoint: 'https://evil.example/x', keys })).status).toBe(400);
    expect(okEndpoint('https://push.apple.com.evil.example/x')).toBe(false);
    await make([item({ date: '2027-03-01', time: '10:00' })]);
    expect([await sendDue(env, new Date(at.getTime() - 60_000)), await sendDue(env, at), await sendDue(env, at)]).toEqual([0, 1, 0]);
    expect(ends.sort()).toEqual(['/new', '/old']);
    expect((await env.DB.prepare('SELECT count(*) n FROM devices').first()).n).toBe(1);
  });
  it('αν αποτύχει το ένα κινητό, ξαναχτυπά μόνο σε αυτό', async () => {
    const at = Date.UTC(2027, 2, 1, 7, 0), ends: string[] = []; let busy = true;
    stub((u) => { ends.push(u.pathname); return new Response('', { status: u.pathname === '/mama' && busy ? 503 : 201 }); });
    const k = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
    const keys = { p256dh: Buffer.from((await crypto.subtle.exportKey('raw', k.publicKey)) as ArrayBuffer).toString('base64url'), auth: 'AAAAAAAAAAAAAAAAAAAAAA' };
    for (const p of ['mama', 'owner']) await call('mama', 'POST', '/api/devices', { endpoint: `https://web.push.apple.com/${p}`, keys });
    await make([item({ date: '2027-03-01', time: '10:00' })]);
    await sendDue(env, new Date(at)); await sendDue(env, new Date(at + 60_000)); busy = false;
    await sendDue(env, new Date(at + 120_000)); await sendDue(env, new Date(at + 180_000));
    expect(ends.sort()).toEqual(['/mama', '/mama', '/mama', '/owner']);
  });
});
