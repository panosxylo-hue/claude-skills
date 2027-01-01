// Διαβάζει ένα απλό ελληνικό μήνυμα και βγάζει καταχωρίσεις. Χωρίς AI, χωρίς χρέωση.
// Το ίδιο αρχείο τρέχει στο κινητό (άμεση προεπισκόπηση) και στον server (φωνή).
// Οι ημερομηνίες είναι πάντα κείμενο 'ΕΕΕΕ-ΜΜ-ΗΗ', ώστε να μην εξαρτώνται από τη ζώνη ώρας της μηχανής.

export const DAYS = ['Κυριακή', 'Δευτέρα', 'Τρίτη', 'Τετάρτη', 'Πέμπτη', 'Παρασκευή', 'Σάββατο'];
export const MONTHS = ['Ιανουαρίου', 'Φεβρουαρίου', 'Μαρτίου', 'Απριλίου', 'Μαΐου', 'Ιουνίου', 'Ιουλίου', 'Αυγούστου', 'Σεπτεμβρίου', 'Οκτωβρίου', 'Νοεμβρίου', 'Δεκεμβρίου'];

/** Πεζά, χωρίς τόνους. Κρατά το ίδιο μήκος με το NFC κείμενο, ώστε οι θέσεις να ταιριάζουν. */
export const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ς/g, 'σ');

const DOT = '\u2024'; // κρατά τις τελείες των συντομογραφιών έξω από το σπάσιμο προτάσεων
const pad = (n) => String(n).padStart(2, '0');
const utc = (iso) => new Date(iso + 'T12:00:00Z');
const toIso = (d) => d.toISOString().slice(0, 10);
export const addDays = (iso, n) => { const d = utc(iso); d.setUTCDate(d.getUTCDate() + n); return toIso(d); };
export const weekday = (iso) => utc(iso).getUTCDay();
export const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(utc(s).getTime()) && toIso(utc(s)) === s;
export const isTime = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

/** Προεπιλεγμένη υπενθύμιση ανά είδος: none | at | h1 | morning */
export const defaultReminder = (type, time) => {
  if (type === 'task') return 'none';
  if (type === 'rem') return time ? 'at' : 'morning';
  return time ? 'h1' : 'none';
};

const WORDS = { μια: 1, ενα: 1, μιαμιση: 1.5, δυο: 2, δυομισι: 2.5, τρεισ: 3, τρεισημισι: 3.5, τεσσερισ: 4, τεσσερισημισι: 4.5, πεντε: 5, πεντεμισι: 5.5, εξι: 6, εξιμισι: 6.5, εφτα: 7, επτα: 7, εφταμισι: 7.5, επταμισι: 7.5, οχτω: 8, οκτω: 8, οχτωμισι: 8.5, οκτωμισι: 8.5, εννια: 9, εννεα: 9, εννιαμισι: 9.5, δεκα: 10, δεκαμισι: 10.5, εντεκα: 11, εντεκαμισι: 11.5, δωδεκα: 12, δωδεκαμισι: 12.5 };
const WORD = Object.keys(WORDS).sort((a, b) => b.length - a.length).join('|');
const L = '(?<![α-ωa-z\\d])';
const R = '(?![α-ωa-z\\d])';
const PART = '(πρωι|μεσημερι|απογευμα|βραδυ|πμ|μμ)';
const WEEK = DAYS.map(plain).join('|');
const MON = MONTHS.map(plain).join('|');
const TIMES = [
  // 10:30, 10.30, στις 10:30
  new RegExp(`(?<![\\d:./])(?:${L}(?:στισ|στη|απο τισ|κατα τισ|ωρα)\\s+)?(\\d{1,2})[:.]([0-5]\\d)(?![\\d/.]\\d|\\d)`, 'g'),
  // στις 10, στις έντεκα και μισή, στη μία, από τις 5
  new RegExp(`${L}(?:στισ|στη|απο τισ|κατα τισ|ωρα)\\s+(\\d{1,2}|${WORD})${R}(?![:.]\\d)(?:\\s+(και|παρα)\\s+(μιση|τεταρτο|\\d{1,2}|πεντε|δεκα|εικοσι)${R})?(?:\\s+η\\s+ωρα${R})?`, 'g'),
  // 12 η ώρα, δώδεκα η ώρα
  new RegExp(`${L}(\\d{1,2}|${WORD})\\s+η\\s+ωρα${R}`, 'g'),
  // 6 το απόγευμα, εννιά το πρωί
  new RegExp(`${L}(\\d{1,2}|${WORD})(?:\\s+(και|παρα)\\s+(μιση|τεταρτο|\\d{1,2})${R})?(?=\\s*(?:το\\s+)?${PART}${R})`, 'g'),
];
const MIN = { μιση: 30, τεταρτο: 15, πεντε: 5, δεκα: 10, εικοσι: 20 };

function readTime(m, style) {
  let h, mi;
  if (style === 0) { h = +m[1]; mi = +m[2]; } else {
    const v = WORDS[m[1]] ?? +m[1];
    h = Math.floor(v); mi = Math.round((v - h) * 60);
    if (m[2]) { const q = MIN[m[3]] ?? +m[3]; if (m[2] === 'και') mi = q; else { h -= 1; mi = 60 - q; } }
  }
  return h >= 0 && h <= 24 && mi >= 0 && mi < 60 ? { h, mi } : null;
}

/** Όλες οι ώρες σε ένα κομμάτι, με τη σειρά, χωρίς επικαλύψεις. */
function findTimes(n) {
  const all = [];
  TIMES.forEach((re, style) => {
    for (const m of n.matchAll(re)) {
      const a = m.index, b = a + m[0].length, t = readTime(m, style);
      if (!t || all.some((x) => a < x.b && b > x.a)) continue;
      const tail = n.slice(b).match(new RegExp(`^\\s*(?:το\\s+)?${PART}${R}`));
      all.push({ a, b: tail ? b + tail[0].length : b, ...t, part: tail ? tail[1] : '', zero: /^0\d/.test(m[1] || '') });
    }
  });
  return all.sort((x, y) => x.a - y.a);
}

/** Σπάει μια πρόταση σε κομμάτια: «..., να ...», «... και την Τρίτη ...», δεύτερη ώρα μέσα στην ίδια φράση. */
function clauses(line) {
  const n = plain(line), cuts = new Set([0]);
  const start = `(?:να|σημερα|αυριο|μεθαυριο|μετα|υστερα|επισησ|εχω|εχει|στισ\\s+(?:\\d|${WORD})|στη\\s+μια|(?:την?|το)\\s+(?:${WEEK})|${WEEK}|\\d{1,2}[:.]\\d{2})${R}`;
  for (const m of n.matchAll(new RegExp(`(?:,|\\s+και)\\s+(?=${start})`, 'g'))) cuts.add(m.index + m[0].length);
  const t = findTimes(n);
  for (let i = 1; i < t.length; i++) {
    const before = n.slice(t[i - 1].b, t[i].a);
    if (/^\s*(?:-|–|με|μεχρι|εωσ|ωσ)?\s*(?:τισ|και)?\s*$/.test(before) || /(?:μεχρι|εωσ|ωσ)\s*(?:τισ\s*)?$/.test(before)) continue;
    if (![...cuts].some((c) => c >= t[i - 1].b && c <= t[i].a)) cuts.add(t[i].a);
  }
  const c = [...cuts].sort((a, b) => a - b);
  return c.map((a, i) => line.slice(a, c[i + 1] ?? line.length).replace(/(?:,|\s+και)\s*$/i, '').trim()).filter(Boolean);
}

function extract(src, today) {
  let t = src, n = plain(src);
  const cut = (a, b) => { const gap = ' '.repeat(b - a); t = t.slice(0, a) + gap + t.slice(b); n = n.slice(0, a) + gap + n.slice(b); };
  const take = (re) => { const m = n.match(re); if (m) cut(m.index, m.index + m[0].length); return m; };
  const flags = {
    call: /τηλεφωνησ|τηλεφωνημα|τηλεφωνο (?:σ|με )|παρ(?:ω|ε|ει)\s(?:\S+\s){0,4}τηλ|καλεσ(?:ω|ε)/.test(n),
    rem: /θυμ(?:η|ι)σ|ξεχασω|χαπι|φαρμακ(?!ει)/.test(n),
    appt: /ραντεβου/.test(n),
    na: /(?<![α-ω])να\s/.test(n),
  };
  const ph = take(/(?:(?:τηλ|τηλεφωνο|κινητο|κιν)\s*[:.\u2024]?\s*)?(?<![\d:.])((?:(?:\+|00)30[\s.-]?)?[26]\d(?:[\s.-]?\d){8})(?!\d)/);
  const phone = ph ? ph[1].trim() : '';

  const dates = [];
  const future = (y, mo, d) => {
    const s = `${y}-${pad(mo)}-${pad(d)}`;
    if (!isDate(s)) return null;
    return s < addDays(today, -1) ? `${y + 1}-${pad(mo)}-${pad(d)}` : s;
  };
  const y = +today.slice(0, 4);
  let m, tonight = false;
  if (take(new RegExp(`${L}μεθαυριο${R}`))) dates.push(addDays(today, 2));
  else if (take(new RegExp(`${L}αυριο${R}`))) dates.push(addDays(today, 1));
  else if (take(new RegExp(`${L}σημερα${R}`))) dates.push(today);
  else if (take(new RegExp(`${L}αποψε${R}`))) { dates.push(today); tonight = true; }
  else if ((m = take(new RegExp(`${L}σε\\s+(\\d{1,2}|${WORD})\\s+(μερ|εβδομαδ|βδομαδ)[α-ω]+`)))) dates.push(addDays(today, (WORDS[m[1]] ?? +m[1]) * (m[2] === 'μερ' ? 1 : 7)));
  const named = take(new RegExp(`(?<![\\d:])(?:(?:${L}(?:${WEEK})\\s*,?\\s+)?${L}(?:στισ|την|τησ)?\\s*)?(?<!\\d)(\\d{1,2}|${L}πρωτη)(?:ησ?)?\\s+(${MON})(?:\\s+(20\\d\\d))?${R}`));
  if (named && !dates.length) {
    const d = named[1] === 'πρωτη' ? 1 : +named[1], mo = MONTHS.map(plain).indexOf(named[2]) + 1;
    const s = named[3] ? `${named[3]}-${pad(mo)}-${pad(d)}` : future(y, mo, d);
    if (s && isDate(s)) dates.push(s);
  }
  const num = take(new RegExp(`(?:${L}(?:${WEEK})\\s*,?\\s+)?(?:${L}στισ\\s+)?(?<![\\d:/.])(\\d{1,2})/(\\d{1,2})(?:/(\\d{4}|\\d{2}))?(?![\\d/:])`));
  if (num && !dates.length) {
    const s = num[3] ? `${num[3].length === 2 ? '20' + num[3] : num[3]}-${pad(num[2])}-${pad(num[1])}` : future(y, +num[2], +num[1]);
    if (s && isDate(s)) dates.push(s);
  }
  if (!dates.length && (m = take(new RegExp(`${L}(?:(?:αυτη|αυτο|την?|το)\\s+)*(?:(?:επομενη|επομενο|ερχομενη|ερχομενο|αλλη|αλλο)\\s+)?(${WEEK})${R}`)))) {
    dates.push(addDays(today, ((DAYS.map(plain).indexOf(m[1]) - weekday(today) + 7) % 7) || 7));
  }

  let time = '', shift = 0;
  const found = findTimes(n);
  if (found.length) {
    const f = found[0];
    cut(f.a, f.b);
    const range = n.slice(f.b).match(/^\s*(?:-|–|με|μεχρι|εωσ|ωσ)\s*(?:τισ\s*)?\d{1,2}(?:[:.]\d{2})?(?![\d:])/);
    if (range) cut(f.b, f.b + range[0].length);
    let { h, mi, part } = f;
    if (!part) { const p = take(new RegExp(`${L}(?:το\\s+)?${PART}${R}`)); part = p ? p[1] : tonight ? 'βραδυ' : ''; }
    if (part === 'βραδυ' && (h === 12 || h <= 4)) { h %= 12; shift = 1; }
    else if (part === 'πμ' && h === 12) h = 0;
    else if (part === 'απογευμα' || part === 'βραδυ' || part === 'μμ' || (part === 'μεσημερι' && h < 5)) { if (h < 12) h += 12; }
    else if (!part && !f.zero && h >= 1 && h <= 7) h += 12;
    time = `${pad(h % 24)}:${pad(mi)}`;
  }
  return { src, dates, time, shift, phone, rest: t, flags };
}

const LEAD = /^(?:και|μετά|ύστερα|επίσης|λοιπόν|θέλω|πρέπει|να|θα|έχω|έχει|μη|μην|ξεχάσω|ξεχάσει|θύμισέ μου|θυμήσου|ότι|πως|καινούρ[γ]?ιο(?=\s+ραντεβού)|νέο(?=\s+ραντεβού)|ένα(?=\s+ραντεβού)|ραντεβού(?=\s+στ))\s+/i;
const tidy = (x) => x.replace(/\s+/g, ' ').replace(/^[\s,·:;.–-]+|[\s,·:;.–-]+$/g, '');
const strip = (x) => { let s = tidy(x), was; do { was = s; s = s.replace(LEAD, '').replace(/^(ραντεβού)\s+(?:έχω|έχει)(?=\s|$)/i, '$1'); } while (s !== was); return s; };
const upper = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function finish(p) {
  const [first = '', ...more] = p.rest.split(',').map(tidy).filter(Boolean);
  let body = first, notes = more.join(', '), place = '';
  if (!p.flags.call) {
    const pm = body.match(/(?<![α-ωΑ-Ωά-ώ])(στο|στη|στην|στον|στου|στα)\s+(.+)$/i);
    if (pm) {
      let tail = pm[2], head = body.slice(0, pm.index);
      const last = tail.search(/\s(?:στο|στη|στην|στον|στου|στα)\s/i);
      if (last >= 0) { head += pm[1] + ' ' + tail.slice(0, last); tail = tail.slice(last).trim().replace(/^\S+\s+/, ''); }
      const h = strip(head);
      if (h && !/^(?:πάω|ραντεβού|πάμε|περάσω|πάει)$/i.test(h)) { place = tidy(tail); body = head; }
    }
  }
  if (!place && notes) {
    const ad = notes.match(/(?:οδός\s+|λεωφ\S*\s+)?[Α-ΩΆ-Ώ][α-ωά-ώΐΰ]+(?:\s[Α-ΩΆ-Ώ][α-ωά-ώΐΰ]+)?\s\d{1,3}(?!\d)/);
    if (ad) { place = ad[0]; notes = tidy(notes.replace(ad[0], '').replace(/,\s*,/g, ',')); }
  }
  if (!place && notes && !p.flags.call) {
    const at = notes.match(/^(?:στο|στη|στην|στον)\s+([^,]+)(?:,\s*(.*))?$/i);
    if (at) { place = tidy(at[1]); notes = at[2] || ''; }
  }
  let title = strip(body).replace(/^(?:στον|στο|στη|στην)\s+/i, '');
  if (/^[α-ωά-ώ]+[ωώ](?=\s|$)/.test(title) && p.flags.na) title = 'Να ' + title;
  title = title.replace(/^(\S*(?:ίατρο|γιατρό))$/i, '$1ς');
  const dots = (x) => x.replaceAll(DOT, '.');
  return { title: upper(dots(title)), place: upper(dots(place)), notes: dots(notes) };
}

/**
 * @param {string} text  Το μήνυμα, όπως γράφτηκε ή ειπώθηκε.
 * @param {string} today Η σημερινή μέρα στην Ελλάδα, 'ΕΕΕΕ-ΜΜ-ΗΗ'.
 */
export function readMessage(text, today) {
  const src = String(text).normalize('NFC').slice(0, 8000)
    .replace(/(?<![α-ωά-ώ])π\.\s?μ\.?/gi, 'πμ').replace(/(?<![α-ωά-ώ])μ\.\s?μ\.?/gi, 'μμ')
    .replace(/(?<![Α-Ωα-ωά-ώΆ-Ώ])(κα|κ|κος|δρ|τηλ|κιν|αρ|οδ|λεωφ|αγ)\./gi, '$1' + DOT);
  const groups = src.split(/[\n;•]+|[.!?](?=\s|$)/).map((x) => x.trim().replace(/^[-*–]\s*/, '')).filter((x) => /[\p{L}\d]/u.test(x));
  const out = [];
  let carry = today, held = null;
  const empty = (p) => !strip(p.rest.replace(/,/g, ' '));
  for (const g of groups) {
    const parts = clauses(g).map((c) => extract(c, today));
    const merged = [];
    let lead = held; held = null;
    const join = (a, b) => ({ ...b, src: a.src + ', ' + b.src, dates: [...a.dates, ...b.dates], time: b.time || a.time, shift: b.time ? b.shift : a.shift, phone: b.phone || a.phone, rest: a.rest + ' ' + b.rest, flags: { call: a.flags.call || b.flags.call, rem: a.flags.rem || b.flags.rem, appt: a.flags.appt || b.flags.appt, na: a.flags.na || b.flags.na } });
    for (const p of parts) {
      if (empty(p)) {
        const prev = merged.at(-1) ?? (lead || p.dates.length || p.time ? null : out.at(-1)?.raw);
        const fits = prev && !(p.time && prev.time) && !(p.dates.length && prev.dates.length) && !(p.phone && prev.phone);
        if (fits && merged.length) { Object.assign(prev, { dates: prev.dates.length ? prev.dates : p.dates, time: prev.time || p.time, shift: prev.time ? prev.shift : p.shift, phone: prev.phone || p.phone, src: prev.src + ', ' + p.src }); continue; }
        if (fits && p.phone) { const last = out.at(-1); last.phone = prev.phone = p.phone; last.src += '\n' + p.src; continue; }
        lead = lead ? join(lead, p) : p;
        continue;
      }
      merged.push(lead ? join(lead, p) : p);
      lead = null;
    }
    // Σκέτη ημερομηνία σε δική της γραμμή είναι τίτλος μέρας. Σκέτη ώρα περιμένει την επόμενη γραμμή.
    if (lead) { if (lead.dates.length && !lead.time) carry = lead.dates[0]; else if (lead.time) held = lead; }
    for (const p of merged) {
      if (p.dates.length) carry = p.dates[0];
      const { title, place, notes } = finish(p);
      if (!title) continue;
      const days = [...new Set(p.dates.length ? p.dates : [carry])];
      const type = p.flags.call ? 'call' : p.flags.rem ? 'rem' : p.flags.appt || (p.time && !/^(?:να\s+)?(?:πάρω|αγοράσω|πληρώσω|πλύνω|ποτίσω|μαγειρέψω)/i.test(title)) ? 'appt' : 'task';
      days.forEach((d, i) => {
        out.push({ raw: p, src: days.length > 1 ? `${p.src} #${i + 1}` : p.src, type, title, date: addDays(d, p.shift), time: p.time, place, phone: p.phone, notes, reminder: defaultReminder(type, p.time) });
      });
    }
  }
  return out.slice(0, 30).map(({ raw, ...x }) => ({ ...x, src: x.src.replaceAll(DOT, '.'), title: x.title.slice(0, 200), place: x.place.slice(0, 200), notes: x.notes.slice(0, 1000) }));
}
