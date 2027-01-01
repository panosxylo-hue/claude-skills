import { Component, html, render } from './vendor/preact-htm.js';
import { DAYS, MONTHS, addDays, defaultReminder, isDate, readMessage, weekday } from './parser.js';
import { ApiError, api, newId } from './api.js';
import { record, toJpeg } from './media.js';
import { unsent } from './unsent.js';

const clock = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Athens', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const now = () => clock.format(new Date()).replace(' ', 'T');
const today = () => now().slice(0, 10);

const KIND = { appt: 'Ραντεβού', call: 'Τηλεφώνημα', task: 'Εργασία', rem: 'Υπενθύμιση' };
const AI = { claude: 'Claude', openai: 'ChatGPT', gemini: 'Gemini' };
const ACTION = { create: 'Μπήκε', edit: 'Άλλαξε', done: 'Έγινε', undone: 'Ξανάνοιξε', delete: 'Διαγράφηκε', restore: 'Επανήλθε', calendar: 'Άλλαξε από το Calendar' };
const ICON = {
  appt: 'M5 6.5h14v13H5zM5 10.5h14M9 4v4M15 4v4',
  call: 'M6.5 4.5h3l1.5 4-2 1.5a11 11 0 0 0 5 5l1.5-2 4 1.5v3a2 2 0 0 1-2 2A15 15 0 0 1 4.500 6.500a2 2 0 0 1 2-2z',
  task: 'M9.5 7h10M9.5 12h10M9.5 17h10M5 7h.01M5 12h.01M5 17h.01',
  rem: 'M6.5 17V11a5.5 5.5 0 0 1 11 0v6l1.5 1.5H5zM10.5 21h3',
  place: 'M12 21c4-4.600 6.500-8 6.500-11a6.500 6.500 0 1 0-13 0c0 3 2.500 6.400 6.500 11zM12 12.200a2.200 2.200 0 1 0 0-4.400 2.200 2.200 0 0 0 0 4.400z',
  left: 'M14.5 5.5L8 12l6.5 6.5',
  right: 'M9.5 5.5L16 12l-6.500 6.500',
  camera: 'M4.5 8h3l1.600-2.500h5.800L16.500 8h3A1.500 1.500 0 0 1 21 9.500v8a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 17.500v-8A1.500 1.500 0 0 1 4.500 8zM12 9.800a3.400 3.400 0 1 0 0 6.800 3.400 3.400 0 0 0 0-6.800z',
  mic: 'M12 3.500a2.700 2.700 0 0 1 2.700 2.700v5a2.700 2.700 0 0 1-5.400 0v-5A2.700 2.700 0 0 1 12 3.500zM6.200 11.200a5.800 5.800 0 0 0 11.600 0M12 17v3.500',
  pen: 'M5 19l1-4.200L16.200 4.600a1.800 1.800 0 0 1 2.500 0l.7.7a1.800 1.800 0 0 1 0 2.500L9.200 18zM14.300 6.500l3.200 3.200',
};
const Icon = ({ d, size = 24, width = 2 }) => html`<svg aria-hidden="true" width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width=${width} stroke-linecap="round" stroke-linejoin="round"><path d=${ICON[d]} /></svg>`;
const Tick = ({ size = 42 }) => html`<svg aria-hidden="true" class="tick" width=${size} height=${size * 0.94} viewBox="0 0 34 32"><path class="ink" pathLength="1" d="M6 17c2.300 1.600 4.200 4 5.400 6.800C15 15.500 21 9.500 30 5" /></svg>`;

const dateText = (d) => `${DAYS[weekday(d)]} ${+d.slice(8)} ${MONTHS[+d.slice(5, 7) - 1]}`;
const dayName = (d) => (d === today() ? 'Σήμερα' : d === addDays(today(), 1) ? 'Αύριο' : d === addDays(today(), -1) ? 'Χθες' : DAYS[weekday(d)]);
const near = (d) => d >= addDays(today(), -1) && d <= addDays(today(), 1);
const when = (x) => (near(x.date) ? dayName(x.date) : dateText(x.date)) + (x.time ? ` στις ${x.time}` : ', χωρίς ώρα');
const details = (x) => [x.place, x.phone, x.notes].filter(Boolean).join(', ');
const tel = (p) => 'tel:' + p.replace(/[^\d+]/g, '');
const maps = (p) => 'https://maps.apple.com/?q=' + encodeURIComponent(p);
const order = (a, b) => a.date.localeCompare(b.date) || (a.time || '99').localeCompare(b.time || '99') || a.title.localeCompare(b.title, 'el');
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* ιδιωτική περιήγηση */ } }, json: (k) => { try { return JSON.parse(store.get(k)); } catch { return null; } } };
const FIELDS = ['type', 'title', 'date', 'time', 'place', 'phone', 'notes', 'reminder'];
const fieldsOf = (x) => Object.fromEntries(FIELDS.map((k) => [k, x[k] ?? '']));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const MAX_VOICE = 90;
const awake = () => navigator.wakeLock?.request('screen').catch(() => null);

class App extends Component {
  state = {
    me: null, items: [], loaded: false, login: false, screen: 'home', view: 'day', day: today(), dir: 'l', flip: 0, wide: matchMedia('(min-width: 980px)').matches,
    toast: null, text: store.get('draft') || '', keep: store.json('keep') || {}, ai: null, asking: '', saving: false, form: null, done: null, photo: null, voice: null, old: null, push: 'unknown',
  };
  busy = new Set();
  moves = 0;
  lastDay = today();
  sent = store.json('sent');
  visit = 0; // αλλάζει με κάθε οθόνη, ώστε μια απάντηση που άργησε να μην πειράξει την επόμενη

  componentDidMount() {
    matchMedia('(min-width: 980px)').addEventListener('change', (e) => this.setState({ wide: e.matches }));
    addEventListener('popstate', () => { this.pushed = false; this.leave(); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.refresh(); });
    setInterval(() => { if (!document.hidden) this.refresh(); }, 60_000);
    navigator.serviceWorker?.addEventListener('message', (e) => { if (isDate(e.data?.date)) this.openDay(e.data.date); });
    const hash = location.hash.slice(1);
    if (isDate(hash)) { history.replaceState(null, '', '/'); this.setState({ day: hash }); }
    this.start();
  }
  componentDidUpdate(_, old) {
    if (old.screen !== this.state.screen) { scrollTo(0, 0); document.querySelector('h1')?.focus({ preventScroll: true }); }
    if (old.text !== this.state.text) store.set('draft', this.state.text);
    if (old.keep !== this.state.keep) store.set('keep', JSON.stringify(this.state.keep));
    const { form } = this.state;
    if (old.form !== form) store.set('form', form && !same(fieldsOf(form), form.was) ? JSON.stringify({ ...form, log: null, error: '', at: Date.now() }) : null);
    if (old.screen !== this.state.screen || this.nextId !== this.nextWas) { this.nextWas = this.nextId; this.moved = performance.now(); }
  }
  /** Το δεύτερο χτύπημα ενός διπλού πατήματος πέφτει σε κουμπί που μόλις άλλαξε κάτω από το δάχτυλο. Δεν το μετράμε. */
  guard = (e) => {
    if (e.detail && e.timeStamp - (this.moved ?? -1e4) < 450 && e.target.closest?.('.dock, .acts')) { e.preventDefault(); e.stopPropagation(); }
  };
  async start() {
    try {
      const [me, list] = await Promise.all([api('GET', '/me'), api('GET', '/entries')]);
      this.setState({ me, items: list.entries, loaded: true, login: false });
      this.checkPush(me);
      this.resume();
    } catch (e) { this.fail(e); }
  }
  /** Ό,τι έμεινε στη μέση πριν κλείσει η εφαρμογή ή λήξει η είσοδος. */
  async resume() {
    const fresh = (at) => Date.now() - at < 864e5, form = store.json('form');
    if (form && fresh(form.at) && this.state.screen === 'home') { this.go('form', { form: { ...form, from: form.draft ? 'write' : 'home' } }); this.say('Συνέχισε από εκεί που έμεινες'); return; }
    const x = await unsent.last();
    if (!x || this.state.screen !== 'home') return;
    if (!fresh(x.at) || (x.kind === 'photo' && !this.state.me.photo)) return unsent.drop(x.id);
    this.retry(x.kind, x, x.kind === 'photo' ? 'Αυτή η φωτογραφία δεν πρόλαβε να περάσει. Πάτα «Ξανά».' : 'Η τελευταία ηχογράφηση δεν πρόλαβε να περάσει. Πάτα «Ξανά».');
  }
  retry(kind, v, error) {
    this.leave();
    if (kind === 'photo') this.go('photo', { photo: { id: v.id, blob: v.blob, url: URL.createObjectURL(v.blob), error } });
    else this.go('voice', { voice: { phase: 'error', error, retry: { id: v.id, blob: v.blob } } });
  }
  async refresh() {
    if (!this.state.me) return this.start();
    const t = today();
    if (this.lastDay !== t && this.state.day === this.lastDay) this.setState({ day: t });
    this.lastDay = t;
    const moves = this.moves;
    try {
      const { entries } = await api('GET', '/entries');
      if (moves === this.moves && !this.busy.size) this.setState({ items: entries, login: false });
    } catch (e) { if (e.login) this.setState({ login: true }); }
  }

  // Μηνύματα
  say(msg, undo, error, label = 'Αναίρεση') {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.setState({ toast: null }), error ? 9000 : 7000);
    this.setState({ toast: { msg, undo, error, label, key: Math.random() } });
  }
  fail(e) {
    if (e.login) this.setState({ login: true });
    else this.say(e instanceof ApiError ? e.message : 'Κάτι πήγε στραβά. Δοκίμασε ξανά.', null, true);
    if (!(e instanceof ApiError)) console.error(e);
  }
  put(...entries) {
    this.moves++;
    this.setState((s) => {
      const ids = new Set(entries.map((e) => e.id));
      const swap = (l) => [...l.filter((x) => !ids.has(x.id)), ...entries.filter((e) => !e.deleted)].sort(order);
      return { items: swap(s.items), old: s.old?.kind === 'older' && s.old.list ? { ...s.old, list: s.old.list.map((x) => entries.find((e) => e.id === x.id) ?? x).filter((x) => !x.deleted) } : s.old, done: s.done && { ...s.done, entries: s.done.entries.map((x) => entries.find((e) => e.id === x.id) ?? x).filter((x) => !x.deleted) } };
    });
  }

  // Πλοήγηση. Το «πίσω» του κινητού γυρνά στην αρχική αντί να κλείνει το site.
  go(screen, extra = {}) {
    if (!this.pushed) { history.pushState(null, ''); this.pushed = true; }
    this.visit++;
    this.setState({ screen, toast: null, ...extra });
  }
  leave(extra = {}) {
    this.visit++; this.asked = null;
    this.mic?.cancel(); this.mic = null; clearInterval(this.ticker);
    this.job = null;
    this.setState((s) => {
      if (s.photo?.url) URL.revokeObjectURL(s.photo.url);
      return { screen: 'home', form: null, done: null, photo: null, voice: null, old: null, saving: false, asking: '', ...extra };
    });
  }
  home = (extra) => {
    this.leave(extra?.target ? {} : extra);
    if (this.pushed) { this.pushed = false; history.back(); }
  };
  show(view, day = this.state.day) {
    this.setState((s) => {
      const rank = (v, d) => (v === 'week' ? '9' : d);
      const a = rank(s.view, s.day), b = rank(view, day);
      return a === b ? null : { view, day, dir: b > a ? 'l' : 'r', flip: 1 - s.flip };
    });
  }
  openDay(date) { if (this.state.screen !== 'home') this.home(); this.show('day', date); }
  step(n) {
    const d = addDays(this.state.day, n), t = today();
    if (d < addDays(t, -31)) this.openOld('older');
    else if (d <= addDays(t, 370)) this.show('day', d);
  }
  down = (e) => { this.at = e.isPrimary && e.pointerType !== 'mouse' ? [e.clientX, e.clientY] : null; this.swiped = false; };
  up = (e) => {
    if (!this.at || this.state.view !== 'day') return;
    const dx = e.clientX - this.at[0], dy = e.clientY - this.at[1];
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.6) { this.swiped = true; this.step(dx < 0 ? 1 : -1); }
  };
  tap = (e) => { if (this.swiped) { e.preventDefault(); e.stopPropagation(); this.swiped = false; } };

  // Αλλαγές σε καταχωρίσεις
  async change(x, call, ok) {
    if (this.busy.has(x.id)) return null;
    this.busy.add(x.id);
    try {
      const { entry } = await call();
      this.put(entry);
      ok?.(entry);
      return entry;
    } catch (e) {
      this.put(e.entry ?? x);
      const { form } = this.state;
      if (e.entry && form?.id === x.id) {
        // Κρατά ό,τι έγραψε και δείχνει τι άλλαξε αλλού. Το επόμενο «Αποθήκευσε» περνά, και η άλλη μορφή μένει στο ιστορικό.
        const o = e.entry;
        this.setState({ form: { ...form, version: o.version, error: `${o.deleted ? 'Στο μεταξύ διαγράφηκε' : `Στο μεταξύ άλλαξε από αλλού: «${o.title}», ${[when(o), details(o)].filter(Boolean).join(', ')}`}. Πάτα ξανά «Αποθήκευσε» για να κρατήσεις τα δικά σου.` } });
        this.loadLog(o); scrollTo(0, 0);
      } else this.fail(e);
      return null;
    } finally { this.busy.delete(x.id); }
  }
  toggle(x) {
    const done = !x.done;
    if (this.busy.has(x.id)) return;
    this.put({ ...x, done });
    this.change(x, () => api('POST', `/entries/${x.id}/done`, { version: x.version, done }), (e) => { if (done) this.say('Έγινε: ' + x.title, () => this.toggle(e)); else this.setState({ toast: null }); });
  }
  back(entry, to, msg) { return this.change(entry, () => api('POST', `/entries/${entry.id}/restore`, { version: entry.version, to }), () => this.say(msg)); }

  openForm(x, draft) {
    this.go('form', { form: { ...x, was: fieldsOf(x), draft, from: this.state.screen, log: null, error: '' } });
    if (!draft && x.version > 1) this.loadLog(x);
  }
  loadLog(x) {
    api('GET', `/entries/${x.id}/history`).then(({ history: log }) => this.setState((s) => (s.form?.id === x.id ? { form: { ...s.form, log } } : null))).catch(() => {});
  }
  closeForm = () => {
    const from = this.state.form?.from;
    if (from === 'write' || from === 'done' || from === 'old') { this.visit++; this.setState({ screen: from, form: null, saving: false }); } else this.home();
  };
  set = (k) => (e) => {
    const v = e.currentTarget.value;
    this.setState(({ form }) => {
      const f = { ...form, [k]: v, error: '' };
      if (k === 'time' && !!v !== !!form.time && form.reminder !== 'none') f.reminder = v ? defaultReminder(f.type, v) : 'morning';
      return { form: f };
    });
  };
  saveForm = async (e) => {
    e.preventDefault();
    const f = this.state.form, v = fieldsOf(f);
    if (!v.title.trim()) return this.setState({ form: { ...f, error: 'Γράψε τι είναι, για να το αποθηκεύσω.' } }, () => document.getElementById('f-title')?.focus());
    if (!isDate(v.date)) return this.setState({ form: { ...f, error: 'Διάλεξε ημερομηνία, για να το αποθηκεύσω.' } }, () => document.getElementById('f-date')?.focus());
    if (f.draft) return this.toDraft(f, { ...v, unsure: '' });
    if (this.state.saving) return;
    const here = this.visit;
    this.setState({ saving: true });
    const x = this.state.items.find((i) => i.id === f.id) ?? f;
    // Στέλνει την έκδοση που άνοιξε στη φόρμα: αν άλλαξε αλλού στο μεταξύ, το λέει αντί να γράψει από πάνω.
    const saved = await this.change(x, () => api('PUT', `/entries/${f.id}`, { version: f.version, fields: v }));
    if (here !== this.visit) { if (saved) this.say('Αποθηκεύτηκε: ' + saved.title); return; }
    this.setState({ saving: false });
    if (!saved) return;
    this.closeForm();
    if (saved.version !== f.version) this.say('Άλλαξε. Κράτησα και το προηγούμενο.', () => this.back(saved, f.version, 'Γύρισε όπως ήταν'));
  };
  toDraft(f, v) { this.visit++; this.setState((s) => ({ screen: 'write', form: null, keep: { ...s.keep, [f.key]: v } })); }
  remove = async () => {
    const f = this.state.form;
    if (f.draft) return this.toDraft(f, { gone: true });
    const here = this.visit, x = this.state.items.find((i) => i.id === f.id) ?? { ...f, ...f.was };
    const gone = await this.change(x, () => api('DELETE', `/entries/${f.id}?version=${f.version}`));
    if (!gone) return;
    if (here === this.visit) this.closeForm();
    this.say('Διαγράφηκε: ' + gone.title, () => this.back(gone, gone.version - 1, 'Επανήλθε: ' + gone.title));
  };
  // kind: deleted | older
  openOld = async (kind) => {
    this.go('old', { old: { kind, list: null, next: '' } });
    this.moreOld(kind, '');
  };
  moreOld = async (kind, next) => {
    const here = this.visit;
    this.setState((s) => ({ old: { ...s.old, wait: true } }));
    try {
      const r = await api('GET', `/${kind}?after=${encodeURIComponent(next)}`);
      if (here === this.visit) this.setState((s) => ({ old: { ...s.old, wait: false, next: r.next, list: [...(s.old.list ?? []), ...r.entries] } }));
    } catch (e) { if (here === this.visit) { if (next) this.setState((s) => ({ old: { ...s.old, wait: false } })); else this.home(); } this.fail(e); }
  };
  async undelete(x) {
    const e = await this.change(x, () => api('POST', `/entries/${x.id}/restore`, { version: x.version, to: x.version - 1 }));
    if (!e) return;
    this.setState((s) => (s.old?.list ? { old: { ...s.old, list: s.old.list.filter((d) => d.id !== x.id) } } : null));
    this.say('Επανήλθε: ' + x.title);
  }

  // Γράψε
  drafts() {
    const { text, keep, ai } = this.state, seen = {};
    return (ai ?? readMessage(text, today())).map((d) => {
      const n = (seen[d.src] = (seen[d.src] ?? 0) + 1), key = `${d.src}|${n}`;
      return { ...d, ...keep[key], key };
    }).filter((d) => !d.gone);
  }
  type = (e) => this.setState({ text: e.currentTarget.value, ai: null });
  saveAll = async () => {
    const items = this.drafts();
    if (!items.length || this.state.saving) return;
    this.setState({ saving: true });
    // Ίδιο id σε κάθε νέα προσπάθεια για το ίδιο περιεχόμενο, ώστε να μη μπει δύο φορές.
    const body = { origin: 'text', text: this.state.text, items: items.map(fieldsOf) }, print = JSON.stringify(body);
    // Μένει στο κινητό, γιατί το iPhone μπορεί να κλείσει την εφαρμογή πριν έρθει η απάντηση.
    if (this.sent?.print !== print) { this.sent = { print, id: newId() }; store.set('sent', JSON.stringify(this.sent)); }
    const here = this.visit;
    try {
      const { batch, entries } = await api('POST', '/entries', { id: this.sent.id, ...body });
      this.sent = null; store.set('sent', null);
      this.put(...entries);
      this.setState((s) => (s.text === body.text ? { text: '', keep: {}, ai: null } : null));
      if (here === this.visit) { this.home(); if (entries[0]) this.show('day', entries[0].date); }
      this.say(entries.length === 1 ? 'Αποθηκεύτηκε' : `Αποθηκεύτηκαν ${entries.length}`, () => this.undoBatch(batch));
    } catch (e) { if (here === this.visit) this.setState({ saving: false }); this.fail(e); }
  };
  async undoBatch(batch) {
    try {
      const { removed } = await api('DELETE', `/batches/${batch}`);
      this.moves++;
      this.setState((s) => ({ items: s.items.filter((x) => !removed.includes(x.id)) }));
      this.say('Δεν κρατήθηκε τίποτα');
      return true;
    } catch (e) { this.fail(e); return false; }
  }
  async ask(who) {
    if (this.state.asking) return;
    const { screen, done, text } = this.state, src = screen === 'done' ? done.text : text;
    const mine = (this.asked = {});
    this.setState({ asking: who, toast: null });
    try {
      const { items } = await api('POST', '/ask', { who, text: src });
      if (this.asked !== mine) return; // έφυγε από την οθόνη στο μεταξύ: μένει ό,τι είχε
      if (!items.length) this.say(`Το ${AI[who]} δεν βρήκε κάτι για το πρόγραμμα.`, null, true);
      else if (screen === 'write') this.setState((s) => (s.text === src ? { ai: items.map((x, i) => ({ ...x, src: `ai${i}` })), keep: {} } : null));
      else {
        // Πρώτα μπαίνει η νέα λίστα και μετά φεύγει η παλιά, ώστε μια διακοπή να μη σβήσει τίποτα.
        const next = await api('POST', '/entries', { id: newId(), origin: done.origin, text: src, items: items.map(fieldsOf) });
        const { removed } = await api('DELETE', `/batches/${done.batch}`);
        this.setState((s) => ({ items: s.items.filter((x) => !removed.includes(x.id)) }));
        this.put(...next.entries);
        this.setState((s) => (s.done ? { done: { ...s.done, batch: next.batch, entries: next.entries, unsure: {}, by: who } } : null));
      }
    } catch (e) { if (this.asked === mine) { this.fail(e); this.refresh(); } }
    if (this.asked === mine) this.setState({ asking: '' });
  }

  // Κάμερα και φωνή: περνάνε κατευθείαν
  finish(origin, r) {
    this.visit++;
    this.put(...r.entries);
    this.setState((s) => {
      if (s.photo?.url) URL.revokeObjectURL(s.photo.url);
      return { screen: 'done', photo: null, voice: null, toast: null, done: { origin, unsure: {}, ...r }, me: r.photosLeft === undefined ? s.me : { ...s.me, photosLeft: r.photosLeft } };
    });
  }
  pick = async (e) => {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (!file) return;
    const job = (this.job = {});
    this.setState({ photo: { reading: true } });
    let blob;
    try { blob = await toJpeg(file); } catch { if (this.job === job) this.setState({ photo: { error: 'Αυτό το αρχείο δεν ανοίγει σαν φωτογραφία. Διάλεξε άλλη.' } }); return; }
    if (this.job === job) this.sendPhoto({ id: newId(), blob, url: URL.createObjectURL(blob) });
  };
  async sendPhoto(p) {
    const job = (this.job = {});
    this.setState({ photo: { ...p, reading: true, error: '' } });
    const lock = awake(); // όσο διαβάζει, η οθόνη μένει ανοιχτή
    await unsent.keep('photo', p);
    try {
      const r = await api('POST', `/photo?id=${p.id}`, p.blob);
      unsent.drop(p.id);
      if (this.job === job) this.finish('photo', r); else this.late('photo', r, 'Η φωτογραφία πέρασε στο πρόγραμμα');
    } catch (e) {
      if (this.job === job) this.setState({ photo: { ...p, reading: false, error: e.message } }); else this.lateFail('photo', p, e);
      if (e.login) this.setState({ login: true });
    } finally { (await lock)?.release().catch(() => {}); }
  }
  /** Ήρθε απάντηση αφού άλλαξε οθόνη. Λέει τι έγινε στ’ αλήθεια και δεν διακόπτει. */
  late(origin, r, msg) {
    this.put(...r.entries);
    if (r.photosLeft !== undefined) this.setState((s) => ({ me: { ...s.me, photosLeft: r.photosLeft } }));
    if (r.entries.length) this.say(msg, () => { this.leave(); this.go('done', { done: { origin, unsure: {}, ...r } }); }, false, 'Δες');
    else this.say(origin === 'photo' ? 'Δεν βρήκα πρόγραμμα στη φωτογραφία' : 'Δεν κατάλαβα κάτι για το πρόγραμμα από αυτό που είπες', () => { this.leave(); this.go('done', { done: { origin, unsure: {}, ...r } }); }, true, 'Δες');
  }
  lateFail(kind, v, e) { this.say(e.message, () => this.retry(kind, v, e.message), true, 'Ξανά'); }
  openVoice = () => {
    const job = (this.job = {});
    this.go('voice', { voice: { phase: 'wait', sec: 0 } });
    record((level) => this.meter(level), () => this.stopVoice(true)).then((mic) => {
      if (this.job !== job) return mic.cancel();
      this.mic = mic;
      this.setState({ voice: { phase: 'on', sec: 0 } });
      this.ticker = setInterval(() => {
        const sec = Math.floor(mic.seconds()); // μετρά ό,τι έχει γραφτεί, όχι το ρολόι
        if (sec >= MAX_VOICE) this.stopVoice(); else this.setState((s) => (s.voice?.phase === 'on' ? { voice: { ...s.voice, sec } } : null));
      }, 500);
    }).catch((e) => {
      if (this.job !== job) return;
      const no = e.name === 'NotAllowedError', none = e.name === 'NotFoundError' || !navigator.mediaDevices;
      this.setState({ voice: { phase: 'error', error: no ? 'Το μικρόφωνο είναι κλειστό για αυτό το site. Άνοιξέ το από τις Ρυθμίσεις του κινητού και πάτα «Ξανά».' : none ? 'Δεν βρήκα μικρόφωνο σε αυτή τη συσκευή. Μπορείς να το γράψεις.' : 'Το μικρόφωνο δεν άνοιξε. Κλείσε άλλη εφαρμογή που το χρησιμοποιεί και πάτα «Ξανά».' } });
    });
  };
  meter(level) {
    const on = document.querySelectorAll('.bars span'), v = Math.min(1, Math.sqrt(level) * 2.4);
    const shape = [0.55, 0.8, 1, 0.75, 0.5];
    on.forEach((b, i) => { b.style.transform = `scaleY(${Math.max(0.12, v * shape[i] * (0.85 + 0.3 * Math.random()))})`; });
  }
  stopVoice = async (cut) => {
    const mic = this.mic, job = this.job;
    if (!mic) return;
    this.mic = null; clearInterval(this.ticker);
    this.setState({ voice: { phase: 'send' } });
    let blob = null;
    try { blob = await mic.stop(); } catch (e) { console.error(e); }
    if (this.job !== job) return;
    if (!blob) return this.setState({ voice: { phase: 'error', error: 'Δεν άκουσα κάτι. Πάτα «Ξανά» και μίλα κοντά στο κινητό.' } });
    this.sendVoice({ id: newId(), blob, cut: cut === true });
  };
  async sendVoice(v) {
    const job = (this.job = {});
    this.setState({ voice: { phase: 'send' } });
    await unsent.keep('voice', v);
    try {
      const r = await api('POST', `/voice?id=${v.id}`, v.blob);
      unsent.drop(v.id);
      if (this.job === job) this.finish('voice', { ...r, cut: v.cut }); else this.late('voice', r, 'Αυτό που είπες πέρασε στο πρόγραμμα');
    } catch (e) {
      if (this.job === job) this.setState({ voice: { phase: 'error', error: e.message, retry: v } }); else this.lateFail('voice', v, e);
      if (e.login) this.setState({ login: true });
    }
  }
  accept = () => {
    const d = this.state.done.entries[0]?.date;
    this.home();
    if (d) this.show('day', d);
  };
  undoDone = async () => { if (await this.undoBatch(this.state.done.batch)) this.home(); };
  toWrite = (text = '') => {
    this.visit++; this.job = null;
    const v = this.state.voice?.retry ?? (this.state.photo?.blob ? this.state.photo : null);
    if (v) unsent.drop(v.id);
    // Αν υπάρχει ήδη μισό μήνυμα, το καινούριο μπαίνει από κάτω.
    this.setState((s) => ({ screen: 'write', done: null, photo: null, voice: null, text: !text || s.text.includes(text) ? s.text : [s.text.trim(), text].filter(Boolean).join('\n'), ai: null }));
  };

  // Υπενθυμίσεις σε αυτή τη συσκευή
  async checkPush(me) {
    const iphone = /iPhone|iPad/.test(navigator.userAgent);
    if (!('PushManager' in window) || !('Notification' in window) || !navigator.serviceWorker) return this.setState({ push: iphone && !navigator.standalone ? 'install' : 'none' });
    if (Notification.permission === 'denied') return this.setState({ push: 'denied' });
    try {
      const reg = await navigator.serviceWorker.register('/sw.js');
      const sub = Notification.permission === 'granted' ? await reg.pushManager.getSubscription() : null;
      if (sub) await api('POST', '/devices', sub.toJSON());
      this.setState({ push: sub ? 'on' : 'off' });
    } catch (e) { console.error(e); this.setState({ push: 'none' }); }
  }
  pushOn = async () => {
    try {
      const ok = await Notification.requestPermission();
      if (ok !== 'granted') return this.setState({ push: ok === 'denied' ? 'denied' : 'off' });
      const reg = await navigator.serviceWorker.ready;
      const key = Uint8Array.from(atob(this.state.me.push.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      await api('POST', '/devices', sub.toJSON());
      this.setState({ push: 'on' });
      this.say('Οι υπενθυμίσεις θα έρχονται σε αυτή τη συσκευή');
    } catch (e) { if (e instanceof ApiError) this.fail(e); else this.say('Οι υπενθυμίσεις δεν άνοιξαν. Δοκίμασε ξανά σε λίγο.', null, true); }
  };
  pushOff = async () => {
    try {
      const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
      if (sub) { await api('DELETE', '/devices', { endpoint: sub.endpoint }); await sub.unsubscribe(); }
      this.setState({ push: 'off' });
      this.say('Σταμάτησαν οι υπενθυμίσεις σε αυτή τη συσκευή');
    } catch (e) { this.fail(e); }
  };

  // Οθόνες
  head(title, back, label = 'Πίσω') {
    return html`<header class="bar"><button type="button" class="round clear press" aria-label=${label} onClick=${back}><${Icon} d="left" width="2.2" /></button><h1 tabindex="-1">${title}</h1></header>`;
  }
  row(x) {
    const sub = x.place || x.notes || KIND[x.type];
    return html`<li key=${x.id} class=${x.done ? 'row off' : 'row'}>
      <button type="button" class="open" onClick=${() => this.openForm(x)}>
        <span class=${x.time ? 'time' : 'time any'}>${x.time || 'Όποτε'}</span>
        <span class="what"><span class="title">${x.title}</span><span class="sub"><${Icon} d=${x.place ? 'place' : x.type} size="20" width="1.9" /><span>${sub}</span></span></span>
      </button>
      ${x.phone && !x.done && html`<a class="dial" href=${tel(x.phone)} aria-label=${'Κλήση: ' + x.title}><${Icon} d="call" /></a>`}
      <button type="button" class="check" aria-pressed=${x.done} aria-label=${'Έγινε: ' + x.title} onClick=${() => this.toggle(x)}><span>${x.done && html`<${Tick} />`}</span></button>
    </li>`;
  }
  dayView() {
    const { day, items } = this.state, t = today(), list = items.filter((x) => x.date === day), hm = now().slice(11);
    const next = day < t ? null : list.find((x) => x.time && !x.done && (day > t || x.time >= hm));
    this.nextId = next?.id;
    const rest = list.filter((x) => x !== next), tom = items.filter((x) => x.date === addDays(t, 1));
    return html`
      ${next && html`<section key=${next.id} class="smoke next" aria-label=${day === t ? 'Το επόμενο' : 'Το πρώτο'}>
        <button type="button" class="open" onClick=${() => this.openForm(next)}>
          <span class="big"><span class="clock">${next.time}</span><span class="tag">${day === t ? 'το επόμενο' : 'το πρώτο'}</span></span>
          <span class="name">${next.title}</span>
          ${next.place && html`<span class="more">${next.place}</span>`}
          ${next.notes && html`<span class="more">${next.notes}</span>`}
        </button>
        <div class="acts">
          ${next.phone && html`<a class="clear press pillbtn" href=${tel(next.phone)}>Κλήση</a>`}
          ${next.place && html`<a class="clear press pillbtn" href=${maps(next.place)} target="_blank" rel="noreferrer">Χάρτης</a>`}
          <button type="button" class="clear press pillbtn" onClick=${() => this.toggle(next)}>Έγινε</button>
        </div>
      </section>`}
      ${rest.length > 0 && html`<ul class="smoke list">${rest.map((x) => this.row(x))}</ul>`}
      ${!list.length && html`<p class="smoke empty">${day < t ? 'Δεν είχε γραφτεί κάτι αυτή τη μέρα.' : `Ελεύθερη μέρα. Πάτα ${this.state.me.photo ? '«Κάμερα», ' : ''}«Φωνή» ή «Γράψε» για να βάλεις κάτι.`}</p>`}
      ${day === t && !this.state.wide && html`<button type="button" class="clear press tomorrow" onClick=${() => this.step(1)}><span><strong>Αύριο</strong><span>${tom.length ? tom.slice(0, 2).map((x) => (x.time ? x.time + ' ' : '') + x.title).join(', ') + (tom.length > 2 ? ` και ${tom.length - 2} ακόμη` : '') : 'Τίποτα ακόμη'}</span></span><${Icon} d="right" width="2.2" /></button>`}
      ${day === t && this.pushCard()}`;
  }
  pushCard() {
    const { push } = this.state;
    if ((push !== 'off' && push !== 'install') || this.state.pushLater || store.get('pushLater') === push) return null;
    const later = () => { store.set('pushLater', push); this.setState({ pushLater: true }); };
    return html`<section class="clear ask"><h2>Υπενθυμίσεις σε αυτό το κινητό</h2>
      <p>${push === 'install' ? 'Πάτα «Κοινή χρήση» στο Safari, μετά «Προσθήκη στην οθόνη Αφετηρίας», και άνοιξε το πρόγραμμα από εκεί.' : 'Να σου χτυπάει πριν από κάθε ραντεβού;'}</p>
      <div class="acts">${push === 'off' && html`<button type="button" class="pink pillbtn" onClick=${this.pushOn}>Ναι</button>`}<button type="button" class="clear press pillbtn" onClick=${later}>${push === 'off' ? 'Όχι τώρα' : 'Εντάξει'}</button></div></section>`;
  }
  weekView() {
    const t = today(), { items, push } = this.state, days = Array.from({ length: 7 }, (_, i) => addDays(t, i)), later = items.filter((x) => x.date > days[6]);
    return html`<ul class="smoke week">${days.map((d) => {
      const l = items.filter((x) => x.date === d);
      return html`<li key=${d}><button type="button" aria-current=${this.state.wide && d === this.state.day ? 'date' : null} onClick=${() => this.show('day', d)}><span class="wd"><strong>${dayName(d)}</strong><span>${+d.slice(8)} ${MONTHS[+d.slice(5, 7) - 1]}</span></span><span class="wl">${l.length ? l.map((x) => html`<span key=${x.id} class=${x.done ? 'off' : ''}>${x.time && html`<b>${x.time}</b>`}${x.title}</span>`) : html`<span class="off">Ελεύθερη</span>`}</span></button></li>`;
    })}</ul>
    ${later.length > 0 && html`<h2 class="sect">Αργότερα</h2><ul class="smoke week">${later.map((x) => html`<li key=${x.id}><button type="button" onClick=${() => this.openForm(x)}><span class="wl"><span><strong>${x.title}</strong></span><span class="soft">${when(x)}</span></span></button></li>`)}</ul>`}
    <div class="quiet">
      <button type="button" onClick=${() => this.openOld('older')}>Παλιότερα</button>
      <button type="button" onClick=${() => this.openOld('deleted')}>Διαγραμμένα</button>
      ${push === 'on' && html`<button type="button" onClick=${this.pushOff}>Σταμάτα τις υπενθυμίσεις εδώ</button>`}
      ${push === 'off' && html`<button type="button" onClick=${this.pushOn}>Άνοιξε τις υπενθυμίσεις εδώ</button>`}
      ${push === 'denied' && html`<p>Οι ειδοποιήσεις είναι κλειστές για το πρόγραμμα. Άνοιξέ τις από τις Ρυθμίσεις της συσκευής.</p>`}
    </div>`;
  }
  homeScreen() {
    const { view, day, dir, flip, me, wide } = this.state, t = today(), isDay = view === 'day' || wide;
    const at = !isDay ? 2 : day === t ? 0 : day === addDays(t, 1) ? 1 : -1;
    const tabs = [['Σήμερα', () => this.show('day', t)], ['Αύριο', () => this.show('day', addDays(t, 1))], ...(wide ? [] : [['Εβδομάδα', () => this.show('week')]])];
    return html`<main class="home" onPointerDown=${this.down} onPointerUp=${this.up} onClickCapture=${this.tap}>
      <header class="day"><div><h1 tabindex="-1">${isDay ? dayName(day) : 'Εβδομάδα'}</h1><p>${!isDay ? 'Οι επόμενες 7 μέρες' : near(day) ? dateText(day) : `${+day.slice(8)} ${MONTHS[+day.slice(5, 7) - 1]}`}</p></div>
        ${isDay && html`<nav aria-label="Μέρες"><button type="button" class="round clear press" aria-label="Προηγούμενη μέρα" onClick=${() => this.step(-1)}><${Icon} d="left" width="2.2" /></button><button type="button" class="round clear press" aria-label="Επόμενη μέρα" onClick=${() => this.step(1)}><${Icon} d="right" width="2.2" /></button></nav>`}</header>
      <div class=${'clear tabs n' + tabs.length}><div class=${'thumb at' + at} aria-hidden="true"></div>${tabs.map(([label, go], i) => html`<button type="button" key=${label} aria-pressed=${i === at} onClick=${go}>${label}</button>`)}</div>
      <div class="cols"><div key=${view + day} class=${'stack ' + dir + flip}>${isDay ? this.dayView() : this.weekView()}</div>${wide && html`<aside class="stack" aria-label="Εβδομάδα">${this.weekView()}</aside>`}</div>
    </main>
    <div class="dock three">
      ${me.photo && html`<button type="button" class="pink add" onClick=${() => this.go('photo', { photo: {} })}><${Icon} d="camera" size="36" width="1.8" />Κάμερα</button>`}
      <button type="button" class="pink add" onClick=${this.openVoice}><${Icon} d="mic" size="36" width="1.8" />Φωνή</button>
      <button type="button" class="pink add" onClick=${() => this.go('write')}><${Icon} d="pen" size="36" width="1.8" />Γράψε</button>
    </div>`;
  }
  askRow() {
    const { me, asking } = this.state;
    return me.ask.length > 0 && html`<section class="asks"><h2>Δεν το κατάλαβε σωστά; Ρώτα:</h2><div>${me.ask.map((w) => html`<button type="button" key=${w} class="clear press" disabled=${!!asking} aria-busy=${asking === w} onClick=${() => this.ask(w)}>${asking === w ? 'Διαβάζει…' : AI[w]}</button>`)}</div></section>`;
  }
  card(x, open, extra, off) {
    return html`<li key=${x.key ?? x.id}><button type="button" disabled=${!!off} aria-label=${`Διόρθωσε: ${x.title}, ${when(x)}`} onClick=${open}><span class="body"><span class="title">${x.title}</span><span class="soft">${when(x)}</span>${details(x) && html`<span class="soft">${details(x)}</span>`}${x.unsure && html`<span class="warn">Έλεγξε: ${x.unsure}</span>`}${extra && html`<span class="dest">${extra}</span>`}</span><span class="fix">Διόρθωσε</span></button></li>`;
  }
  writeScreen() {
    const d = this.drafts(), { text, saving, ai } = this.state;
    return html`<main class="rise">${this.head('Γράψε το πρόγραμμα', () => this.home())}
      <label class="smoke field msg"><span>Γράψε ή κάνε επικόλληση ένα μήνυμα</span><textarea readonly=${saving} rows="5" maxlength="8000" value=${text} onInput=${this.type} placeholder="Αύριο στις 10 οδοντίατρος…"></textarea></label>
      ${d.length > 0 && html`<h2 class="sect">${ai ? 'Η νέα ανάγνωση' : 'Έτσι το κατάλαβα'}</h2><ul class="smoke cards">${d.map((x) => this.card(x, () => this.openForm(x, true), '', saving))}</ul>`}
      ${text.trim().length > 1 && this.askRow()}
    </main><div class="dock"><button type="button" class="pink cta" disabled=${!d.length || saving} onClick=${this.saveAll}>${saving ? 'Αποθηκεύω…' : !d.length ? 'Γράψε κάτι πρώτα' : d.length === 1 ? 'Αποθήκευσέ το' : `Αποθήκευσε και τα ${d.length}`}</button></div>`;
  }
  photoScreen() {
    const p = this.state.photo ?? {}, left = this.state.me.photosLeft;
    return html`<main class="rise fill">${this.head(p.reading ? 'Διαβάζω το χαρτί' : 'Δείξε μου το χαρτί', () => this.home())}
      <div class="frame">
        ${p.url ? html`<img src=${p.url} alt="Η φωτογραφία που διάλεξες" />` : html`<p>Βάλε όλο το χαρτί μέσα στο κάδρο, με καλό φως και χωρίς σκιά.</p>`}
        <svg class="corners" aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none"><path vector-effect="non-scaling-stroke" d="M4 12V4h12M84 4h12v8M96 88v8H84M16 96H4v-8" /></svg>
        ${p.reading && html`<div class="scan" aria-hidden="true"></div>`}
      </div>
      <div role="status" class="note">${p.reading ? 'Παίρνει μέχρι ένα λεπτό. Κράτα το κινητό ανοιχτό.' : !p.error && left <= 3 ? (left ? `Σου μένουν ${left} για σήμερα.` : 'Έφτασες το όριο για σήμερα. Μπορείς να το γράψεις.') : ''}</div>
      ${p.error && html`<p role="alert" class="problem">${p.error}</p>`}
    </main>
    <div class="dock">${p.error && p.blob ? html`<button type="button" class="clear press cta" onClick=${() => { unsent.drop(p.id); this.setState({ photo: {} }); }}>Άλλη φωτογραφία</button><button type="button" class="pink cta" onClick=${() => this.sendPhoto(p)}>Ξανά</button>`
      : !p.reading && html`<label class="clear press cta small">Από τις φωτογραφίες<input type="file" accept="image/*" onChange=${this.pick} /></label><label class="pink cta wide">Φωτογράφισε<input type="file" accept="image/*" capture="environment" onChange=${this.pick} /></label>`}</div>`;
  }
  voiceScreen() {
    const v = this.state.voice ?? {}, title = { wait: 'Ανοίγω το μικρόφωνο', on: 'Σε ακούω', send: 'Γράφω αυτό που είπες', error: 'Δεν πέρασε ακόμη' }[v.phase];
    const sec = v.sec ?? 0;
    return html`<main class="rise fill">${this.head(title, () => this.home())}
      ${v.phase !== 'error' && html`<div class=${'clear bars ' + v.phase} aria-hidden="true">${[0, 1, 2, 3, 4].map((i) => html`<span key=${i}></span>`)}</div>`}
      ${v.phase === 'on' && html`<p class="count">${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}${sec >= MAX_VOICE - 15 ? `, μένουν ${MAX_VOICE - sec} δευτερόλεπτα` : ''}</p>`}
      ${v.phase === 'error' ? html`<p role="alert" class="problem">${v.error}</p>` : html`<p class="smoke say">Πες μέρα, ώρα, με ποιον και πού. Για παράδειγμα: «Αύριο στις 12 έχω ραντεβού με τον κύριο Νίκο στο Σύνταγμα».</p>`}
    </main>
    <div class="dock">${v.phase === 'error' ? html`<button type="button" class="clear press cta" onClick=${() => this.toWrite()}>Γράψ’ το</button><button type="button" class="pink cta" onClick=${() => (v.retry ? this.sendVoice(v.retry) : this.openVoice())}>Ξανά</button>`
      : html`<button type="button" class="pink cta" disabled=${v.phase !== 'on'} onClick=${() => this.stopVoice()}>${v.phase === 'send' ? 'Μια στιγμή…' : 'Τέλος, πέρασέ το'}</button>`}</div>`;
  }
  doneScreen() {
    const { entries, unsure, text, origin, cut } = this.state.done, n = entries.length;
    const dest = (x) => (x.calendar === 'ok' ? 'Μπήκε στο Calendar' : x.calendar === 'pending' ? 'Θα μπει στο Calendar σε λίγο' : x.time ? 'Μπήκε στο πρόγραμμα' : 'Μπήκε στις σημειώσεις της μέρας');
    if (!n) return html`<main class="rise">${this.head('Δεν βρήκα κάτι να περάσω', () => this.home())}
      <p class="smoke say">${text ? html`${origin === 'voice' ? 'Άκουσα' : 'Διάβασα'}: «${text}»` : origin === 'voice' ? 'Δεν ξεχώρισα λόγια στην ηχογράφηση.' : 'Δεν ξεχώρισα γράμματα στη φωτογραφία.'}</p></main>
      <div class="dock"><button type="button" class="clear press cta" onClick=${() => this.toWrite(text)}>Γράψ’ το</button><button type="button" class="pink cta" onClick=${() => (origin === 'voice' ? this.openVoice() : this.go('photo', { photo: {}, done: null }))}>Ξανά</button></div>`;
    return html`<main class="rise"><header class="bar ok"><${Tick} size="56" /><h1 tabindex="-1">${n === 1 ? 'Πέρασε στο πρόγραμμα' : `Πέρασαν ${n} στο πρόγραμμα`}</h1></header>
      ${cut && html`<p role="alert" class="problem">Η ηχογράφηση κόπηκε στη μέση. Πέρασε ό,τι άκουσα μέχρι εκεί.</p>`}
      <ul class="smoke cards">${entries.map((x) => this.card({ ...x, unsure: x.version === 1 ? unsure[x.id] : '' }, () => this.openForm(x), dest(x), this.state.asking))}</ul>
      ${text && html`<details class="heard"><summary>${origin === 'voice' ? 'Αυτό άκουσα' : 'Αυτό διάβασα'}</summary><p>${text}</p></details>`}
      ${text && this.askRow()}
    </main><div class="dock"><button type="button" class="clear press cta" disabled=${!!this.state.asking} onClick=${this.undoDone}>Αναίρεση</button><button type="button" class="pink cta" onClick=${this.accept}>Εντάξει</button></div>`;
  }
  formScreen() {
    const f = this.state.form, past = (f.log ?? []).filter((h) => h.version < f.version);
    const input = (k, label, type = 'text', more = {}) => html`<label class=${'field f-' + k}><span>${label}</span><input id=${'f-' + k} type=${type} value=${f[k]} onInput=${this.set(k)} aria-invalid=${f.error && ((k === 'title' && !f.title.trim()) || (k === 'date' && !f.date)) ? 'true' : null} ...${more} /></label>`;
    const opts = [['none', 'Καμία'], ...(f.time ? [f.type === 'rem' || f.reminder === 'at' ? ['at', 'Στην ώρα'] : ['h1', '1 ώρα πριν']] : []), ['morning', 'Το πρωί στις 8']];
    const use = (h) => this.setState({ form: { ...f, ...fieldsOf(h.data) } });
    return html`<form novalidate onSubmit=${this.saveForm}><main class="rise">${this.head(f.draft ? 'Διόρθωση' : KIND[f.type], this.closeForm, 'Πίσω χωρίς αλλαγή')}
      ${f.error && html`<p role="alert" class="problem">${f.error}</p>`}
      <div class="smoke fields">
        ${input('title', 'Τι', 'text', { maxlength: 200, enterkeyhint: 'done' })}
        ${input('date', 'Ημερομηνία', 'date', { min: '2020-01-01', max: '2099-12-31' })}${input('time', 'Ώρα', 'time')}
        ${input('place', 'Τοποθεσία', 'text', { maxlength: 200, placeholder: 'Πού είναι' })}
        ${input('phone', 'Τηλέφωνο', 'tel', { maxlength: 40, placeholder: 'Για να παίρνεις με ένα πάτημα' })}
        ${input('notes', 'Σημειώσεις', 'text', { maxlength: 1000, placeholder: 'Κάτι που να θυμάσαι' })}
        <fieldset><legend>Υπενθύμιση</legend><div class=${'opts n' + opts.length}>${opts.map(([v, label]) => html`<button type="button" key=${v} aria-pressed=${f.reminder === v || (v === 'none' && !opts.some((o) => o[0] === f.reminder))} onClick=${() => this.setState({ form: { ...f, reminder: v } })}>${label}</button>`)}</div></fieldset>
      </div>
      ${past.length > 0 && html`<h2 class="sect">Πώς ήταν πριν</h2><ul class="clear past">${past.map((h) => html`<li key=${h.version}><span><strong>${h.data.title}</strong><span class="soft">${when(h.data)}${details(h.data) && `, ${details(h.data)}`}</span><span class="soft">${ACTION[h.action]} ${+h.at.slice(8, 10)}/${+h.at.slice(5, 7)}</span></span><button type="button" class="clear press" aria-label=${`Φέρε πίσω: ${h.data.title}, ${when(h.data)}`} onClick=${() => use(h)}>Φέρ’ το πίσω</button></li>`)}</ul>`}
      <button type="button" class="del" onClick=${this.remove}>${f.draft ? 'Μην το βάλεις' : 'Διαγραφή'}</button>
    </main><div class="dock"><button type="submit" class="pink cta" disabled=${this.state.saving}>${this.state.saving ? 'Αποθηκεύω…' : f.draft ? 'Εντάξει' : 'Αποθήκευσε'}</button></div></form>`;
  }
  oldScreen() {
    const { kind, list, next, wait } = this.state.old ?? {}, gone = kind === 'deleted';
    return html`<main class="rise">${this.head(gone ? 'Διαγραμμένα' : 'Παλιότερα', () => this.home())}
      ${!list ? html`<p class="smoke empty" role="status">Τα φέρνω…</p>` : !list.length ? html`<p class="smoke empty">${gone ? 'Δεν έχει διαγραφεί τίποτα.' : 'Εδώ θα βρίσκεις ό,τι είναι παλιότερο από έναν μήνα.'}</p>`
        : html`<ul class="clear past">${list.map((x) => html`<li key=${x.id}><span><strong>${x.title}</strong><span class="soft">${dateText(x.date)} ${x.date.slice(0, 4)}${x.time && `, ${x.time}`}</span></span>${gone
          ? html`<button type="button" class="clear press" aria-label=${'Φέρε πίσω: ' + x.title} onClick=${() => this.undelete(x)}>Φέρ’ το πίσω</button>`
          : html`<button type="button" class="clear press" aria-label=${'Δες: ' + x.title} onClick=${() => this.openForm(x)}>Δες</button>`}</li>`)}</ul>`}
      ${next && html`<button type="button" class="clear press pillbtn" disabled=${wait} onClick=${() => this.moreOld(kind, next)}>${wait ? 'Τα φέρνω…' : 'Κι άλλα'}</button>`}</main>`;
  }

  render(_, s) {
    if (s.login && !s.loaded) return html`<main class="gate"><h1 tabindex="-1">Η είσοδος έληξε</h1><p>Μπες ξανά με τον κωδικό που θα έρθει στο email σου.</p><button type="button" class="pink cta" onClick=${() => location.reload()}>Μπες ξανά</button></main>`;
    if (!s.loaded) return html`<main class="gate">${s.toast ? html`<h1 tabindex="-1">Δεν άνοιξε το πρόγραμμα</h1><p role="alert">${s.toast.msg}</p><button type="button" class="pink cta" onClick=${() => this.start()}>Ξανά</button>` : html`<p role="status">Ανοίγω το πρόγραμμα…</p>`}</main>`;
    return html`<div class=${'app ' + s.screen} onClickCapture=${this.guard}>${this[s.screen + 'Screen']()}
      ${s.toast && html`<div key=${s.toast.key} class=${s.toast.error ? 'toast bad' : 'toast'} role=${s.toast.error ? 'alert' : 'status'}>${!s.toast.error && html`<${Tick} size="34" />`}<span>${s.toast.msg}</span>${s.toast.undo && html`<button type="button" onClick=${() => { const { undo } = s.toast; this.setState({ toast: null }); undo(); }}>${s.toast.label}</button>`}</div>`}
      ${s.login && html`<div class="login" role="alert"><span>Η είσοδος έληξε. Ό,τι έγραψες ή είπες μένει σε αυτό το κινητό.</span><button type="button" class="pink pillbtn" onClick=${() => location.reload()}>Μπες ξανά</button></div>`}</div>`;
  }
}

const root = document.getElementById('app');
root.textContent = '';
render(html`<${App} />`, root);
