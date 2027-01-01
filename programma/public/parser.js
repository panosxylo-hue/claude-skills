// Διαβάζει ένα απλό ελληνικό μήνυμα και βγάζει καταχωρίσεις. Χωρίς AI, χωρίς χρέωση.
// Το ίδιο αρχείο τρέχει στο κινητό (άμεση προεπισκόπηση) και στον server (φωνή).
// Οι ημερομηνίες είναι πάντα κείμενο 'ΕΕΕΕ-ΜΜ-ΗΗ', ώστε να μην εξαρτώνται από τη ζώνη ώρας της μηχανής.

export const DAYS = ['Κυριακή', 'Δευτέρα', 'Τρίτη', 'Τετάρτη', 'Πέμπτη', 'Παρασκευή', 'Σάββατο'];
export const MONTHS = ['Ιανουαρίου', 'Φεβρουαρίου', 'Μαρτίου', 'Απριλίου', 'Μαΐου', 'Ιουνίου', 'Ιουλίου', 'Αυγούστου', 'Σεπτεμβρίου', 'Οκτωβρίου', 'Νοεμβρίου', 'Δεκεμβρίου'];

/** Πεζά, χωρίς τόνους. Κρατά το ίδιο μήκος με το NFC κείμενο, ώστε οι θέσεις να ταιριάζουν. */
export const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ς/g, 'σ');

const DOT = '\u2024'; // η τελεία μιας συντομογραφίας, ώστε να μη μετρά για τέλος πρότασης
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

/** Προσθέτει μήνες. Η 31η γίνεται τελευταία μέρα όταν ο μήνας είναι μικρότερος. */
function addMonths(iso, n) {
  const [y, m, d] = iso.split('-').map(Number), t = y * 12 + m - 1 + n, yy = Math.floor(t / 12), mm = (t % 12) + 1;
  return `${yy}-${pad(mm)}-${pad(Math.min(d, new Date(Date.UTC(yy, mm, 0)).getUTCDate()))}`;
}

// ---- Λεξιλόγιο. Όλα χωρίς τόνους και με σ αντί για ς, όπως τα βγάζει η plain().
const COUNT = { μια: 1, ενα: 1, εναν: 1, μιαμιση: 1.5, δυο: 2, δυομισι: 2.5, τρεισ: 3, τρια: 3, τρεισημισι: 3.5, τεσσερισ: 4, τεσσερα: 4, τεσσερισημισι: 4.5, τεσσεραμισι: 4.5, πεντε: 5, πεντεμισι: 5.5, εξι: 6, εξιμισι: 6.5, εφτα: 7, επτα: 7, εφταμισι: 7.5, επταμισι: 7.5, οχτω: 8, οκτω: 8, οχτωμισι: 8.5, οκτωμισι: 8.5, εννια: 9, εννεα: 9, εννιαμισι: 9.5, δεκα: 10, δεκαμισι: 10.5, εντεκα: 11, ενδεκα: 11, εντεκαμισι: 11.5, δωδεκα: 12, δωδεκαμισι: 12.5 };
const TEENS = { δεκατρεισ: 13, δεκατρια: 13, δεκατεσσερισ: 14, δεκατεσσερα: 14, δεκαπεντε: 15, δεκαεξι: 16, δεκαεφτα: 17, δεκαεπτα: 17, δεκαοχτω: 18, δεκαοκτω: 18, δεκαεννια: 19, δεκαεννεα: 19, εικοσι: 20, τριαντα: 30, πρωτη: 1 };
const UNITS = { μια: 1, δυο: 2, τρεισ: 3, τεσσερισ: 4, πεντε: 5, εξι: 6, εφτα: 7, επτα: 7, οχτω: 8, οκτω: 8, εννια: 9, εννεα: 9 };
const longest = (o) => Object.keys(o).sort((a, b) => b.length - a.length).join('|');
const HOUR = `\\d{1,2}|${longest(COUNT)}`;
const DAYNUM = `\\d{1,3}|(?:εικοσι|τριαντα)\\s+(?:${longest(UNITS)})|${longest({ ...COUNT, ...TEENS })}`;
const toNum = (w) => {
  if (/^\d+$/.test(w)) return +w;
  const [a, b] = w.split(/\s+/);
  return (TEENS[a] ?? COUNT[a]) + (b ? UNITS[b] : 0);
};
const L = '(?<![α-ωa-z\\d])', R = '(?![α-ωa-z\\d])';
const WEEK = DAYS.map(plain), WEEKRE = WEEK.join('|'), WEEKSHORT = ['κυρ', 'δευ', 'τρι', 'τετ', 'πεμ', 'παρ', 'σαβ'];
const MONTH = ['ιαν(?:ουαρι(?:ου|οσ))?|γεναρησ?', 'φεβ(?:ρουαρι(?:ου|οσ))?|φλεβαρησ?', 'μαρ(?:τι(?:ου|οσ)|τησ?)?', 'απρ(?:ιλι(?:ου|οσ)|ιλησ?)?', 'μαι(?:ου|οσ)|μαησ?', 'ιουν(?:ι(?:ου|οσ)|ησ?)?', 'ιουλ(?:ι(?:ου|οσ)|ησ?)?', 'αυγ(?:ουστ(?:ου|οσ))?', 'σεπτ?(?:εμβρι(?:ου|οσ)|εμβρησ?)?', 'οκτ(?:ωβρι(?:ου|οσ)|ωβρησ?)?', 'νοε(?:μβρι(?:ου|οσ)|μβρησ?)?', 'δεκ(?:εμβρι(?:ου|οσ)|εμβρησ?)?'];
const MONTHRE = MONTH.join('|');
const monthOf = (w) => MONTH.findIndex((m) => new RegExp(`^(?:${m})$`).test(w)) + 1;
const NOUNIT = '(?!\\s*(?:ευρω|€|λεπτα|κιλ|λιτρ|γραμμαρ|mg|ml|%|ατομα|χαπι|σταγον|μοναδ|τεμαχ|φορεσ))';
const PARTS = { πρωι: 'am', πρωινο: 'am', ξημερωματα: 'am', χαραματα: 'am', πμ: 'am', μεσημερι: 'noon', μεσημερακι: 'noon', απογευμα: 'pm', απογευματακι: 'pm', μμ: 'pm', βραδυ: 'night', βραδακι: 'night', μεσανυχτα: 'night' };
const PART = `(${longest(PARTS)})`;
const MIN = { μιση: 30, μισι: 30, τεταρτο: 15, πεντε: 5, δεκα: 10, εικοσι: 20, εικοσιπεντε: 25 };
const PAST = `(?:\\s+(και|παρα)\\s+(μισ[ηι]|τεταρτο|πεντε|δεκα|εικοσιπεντε|εικοσι|[0-5]?\\d)${R})`;
const AT = '(?:στισ|στη|στην|στο|απο\\s+τισ|απο\\s+τη|κατα\\s+τισ|γυρω\\s+στισ|ωρα)';
const UNTIL = '\\s*(?:-|–|με|μεχρι|εωσ|ωσ)\\s*(?:τισ\\s+|τη\\s+)?';
const MEDS = /χαπι|σταγον|δοση|δοσεισ|ινσουλιν|ντεπον|αντιβιωσ|φαρμακ/;
const MEASURE = /πιεση|ζαχαρο|θερμοκρασια|πυρετ/;

/** Βρίσκει κομμάτια στο κείμενο και τα σκεπάζει, ώστε ένας αριθμός να μη διαβαστεί δύο φορές. */
function scanner(n) {
  const marks = [];
  return {
    get text() { return n; },
    marks,
    each(source, make) {
      for (const m of n.matchAll(new RegExp(source, 'g'))) {
        const v = make(m);
        if (!v) continue;
        const a = m.index + (v.skip ?? 0), b = v.end ?? m.index + m[0].length;
        if (marks.some((x) => a < x.b && b > x.a)) continue;
        marks.push({ a, b, ...v });
      }
      for (const x of marks) n = n.slice(0, x.a) + '\u0001'.repeat(x.b - x.a) + n.slice(x.b);
    },
  };
}

function findDates(s, today) {
  const y = +today.slice(0, 4);
  const D = (iso, more) => (iso && isDate(iso) ? { k: 'D', iso, ...more } : null);
  const ymd = (yy, mm, dd) => `${yy}-${pad(mm)}-${pad(dd)}`;
  const coming = (mm, dd) => { const x = ymd(y, mm, dd); return isDate(x) && x >= addDays(today, -1) ? x : ymd(y + 1, mm, dd); };
  const year = (w) => (w.length === 2 ? 2000 + +w : +w);
  const dayOfWeek = (w, next) => {
    const d = ((WEEK.indexOf(w) - weekday(today) + 7) % 7) || 7;
    // «την άλλη Πέμπτη»: η Πέμπτη της επόμενης εβδομάδας, που αρχίζει Δευτέρα
    return addDays(today, next ? 7 - ((weekday(today) + 6) % 7) + ((WEEK.indexOf(w) + 6) % 7) : d);
  };
  const pre = `(?:${L}(?:(?:την?|το|τησ)\\s+)?(?:${WEEKRE}|(?:${WEEKSHORT.join('|')})\u2024?)\\s*,?\\s+)?`;
  const on = `(?:${L}(?:στισ|στη|στην|την|τησ)\\s+)?`;
  s.each(`${pre}${on}${L}(${DAYNUM})(?:ησ?|η)?\\s+(${MONTHRE})\u2024?(?:\\s+(20\\d\\d))?${R}`, (m) => { const mm = monthOf(m[2]), dd = toNum(m[1]); return D(m[3] ? ymd(m[3], mm, dd) : coming(mm, dd)); });
  s.each(`${pre}${on}(?<![\\d:/.,-])(\\d{1,2})/(\\d{1,2})(?:/(\\d{4}|\\d{2}))?(?![\\d/:])${NOUNIT}`, (m) => D(m[3] ? ymd(year(m[3]), m[2], m[1]) : coming(+m[2], +m[1])));
  s.each(`${pre}${on}(?<![\\d:/.,-])(\\d{1,2})[.-](\\d{1,2})[.-](\\d{4}|\\d{2})(?![\\d/:.-])`, (m) => D(ymd(year(m[3]), m[2], m[1])));
  // «15.10 καρδιολόγος στις 12»: ημερομηνία μόνο όταν η ώρα γράφεται αλλού
  if (new RegExp(`${L}(?:στισ|στη|ωρα)\\s+(?:${HOUR})${R}|\\d:[0-5]\\d|${R}\\s+η\\s+ωρα`).test(s.text)) s.each(`${pre}(?<![\\d:/.,-])(?<!${L}(?:στισ|ωρα)\\s)(\\d{1,2})[.-](1[0-2]|0?[1-9])(?![\\d/:.-])${NOUNIT}`, (m) => D(coming(+m[2], +m[1])));
  s.each(`${on}${L}(${DAYNUM})(?:η)?\\s+του\\s+(?:μηνοσ|μηνα)${R}`, (m) => { const x = today.slice(0, 8) + pad(toNum(m[1])); return D(x >= today ? x : addMonths(x, 1)); });
  s.each(`${L}σε\\s+(${DAYNUM})\\s+(μερ|ημερ|εβδομαδ|βδομαδ|μην|χρον)[α-ω]*`, (m) => { const k = toNum(m[1]); return D(m[2] === 'μην' ? addMonths(today, Math.floor(k)) : m[2] === 'χρον' ? addMonths(today, 12 * k) : addDays(today, Math.round(k * (/μερ$/.test(m[2]) ? 1 : 7)))); });
  s.each(`${L}(?:(?:την?|το)\\s+)?(${WEEKRE})\\s+(?:τησ\\s+)?(?:αλλησ?|επομενησ?)\\s+ε?βδομαδασ?${R}`, (m) => D(dayOfWeek(m[1], true)));
  s.each(`${L}(καθε\\s+)?(?:(?:απο|αυτη|αυτο|την?|το|τησ)\\s+)*(?:(αλλη|αλλο|επομενη|επομενο)\\s+|ερχομεν[ηο]\\s+)?(${WEEKRE})${R}`, (m) => D(dayOfWeek(m[3], !!m[2]), { every: !!m[1] }));
  s.each(`${L}(?:(?:την?)\\s+)?(?:αλλη|επομενη)\\s+ε?βδομαδα${R}`, () => D(dayOfWeek('δευτερα', true)));
  s.each(`${L}τον\\s+(?:αλλον?|επομενο)\\s+μηνα${R}`, () => D(addMonths(today, 1)));
  s.each(`${L}(?:απο\\s+)?(μεθαυριο|αυριο|σημερα|αποψε|χθεσ|χτεσ)${R}`, (m) => D(addDays(today, { μεθαυριο: 2, αυριο: 1, σημερα: 0, αποψε: 0 }[m[1]] ?? -1), m[1] === 'αποψε' ? { part: 'night' } : {}));
}

function findTimes(s, all) {
  const T = (m, h, mi, more) => {
    if (!(h >= 0 && h <= 24 && mi >= 0 && mi < 60)) return null;
    let end = m.index + m[0].length, until = '', part = '';
    const rest = () => s.text.slice(end);
    const tail = rest().match(new RegExp(`^\\s*(?:(?:το|τα)\\s+)?${PART}${R}`));
    if (tail) { part = tail[1]; end += tail[0].length; }
    const to = rest().match(new RegExp(`^${UNTIL}(${HOUR})(?:[:.]([0-5]\\d))?${R}(?![:.]\\d)${PAST}?(?:\\s*(?:(?:το|τα)\\s+)?${PART}${R})?`));
    if (to) { until = [COUNT[to[1]] ?? +to[1], +(to[2] ?? 0), to[3], to[4], to[5]]; end += to[0].length; }
    return { k: 'T', h, mi, part, until, zero: /^0\d/.test(m[1] ?? ''), end, ...more };
  };
  const clock = (m, w, sign, q) => {
    const v = COUNT[w] ?? +w;
    let h = Math.floor(v), mi = Math.round((v - h) * 60);
    if (sign) { const x = MIN[q] ?? +q; if (sign === 'και') mi = x; else { h -= 1; mi = 60 - x; } }
    return T(m, h, mi);
  };
  s.each(`(?<![\\d:./,-])(?:${L}${AT}\\s+)?(\\d{1,2})[:.]([0-5]\\d)(?![\\d/]|[.:]\\d)${NOUNIT}`, (m) => T(m, +m[1], +m[2]));
  s.each(`${L}(?:στισ|ωρα)\\s+(\\d{1,2})\\s+([0-5]\\d)(?![\\d/:.,])${NOUNIT}`, (m) => T(m, +m[1], +m[2]));
  s.each(`${L}${AT}\\s+(${HOUR})${R}(?![:.,]\\d)${NOUNIT}${PAST}?(?:\\s+η\\s+ωρα${R})?`, (m) => clock(m, m[1], m[2], m[3]));
  s.each(`${L}(${HOUR})${PAST}?\\s+η\\s+ωρα${R}`, (m) => clock(m, m[1], m[2], m[3]));
  s.each(`(?<!${L}για\\s)${L}(${HOUR})${PAST}${NOUNIT}`, (m) => (/μισ|τεταρτο/.test(m[3]) || m[2] === 'παρα' ? clock(m, m[1], m[2], m[3]) : null));
  // «6 το απόγευμα», αλλά όχι «χάπι 1 το πρωί», «τραπέζι για 6 το βράδυ» ή «πίεση 14 με 8 το πρωί»
  s.each(`(?<!${L}(?:για|με)\\s)(?<![\\d.,/-])${L}(${HOUR})(?=\\s*(?:(?:το|τα)\\s+)?${PART}${R})`, (m) => {
    const v = COUNT[m[1]] ?? +m[1];
    if (MEASURE.test(all) || (MEDS.test(all) && v <= 4) || (PARTS[m[2]] === 'am' && v < 4 && !/ξημ|χαρ/.test(m[2])) || (PARTS[m[2]] === 'night' && v < 2)) return null;
    return clock(m, m[1]);
  });
  if (!s.marks.some((x) => x.k === 'T')) s.each(`(?<![\\d:./,-])(\\d{1,2})\\s?[-–]\\s?(\\d{1,2})(?![\\d/:.,-])${NOUNIT}`, (m) => (+m[1] >= 7 && +m[2] > +m[1] && +m[2] <= 24 ? { k: 'T', h: +m[1], mi: 0, part: '', until: [+m[2], 0], zero: false } : null));
}

function clockOf(t, part) {
  const word = t.part || part || '', p = PARTS[word] ?? word;
  let { h } = t, shift = 0;
  if (p === 'night' && (h === 12 || h === 0 || h <= 4)) { h %= 12; shift = 1; }
  else if (p === 'am') { if (h === 12) h = 0; }
  else if (p === 'pm' || p === 'night' || (p === 'noon' && h < 5)) { if (h < 12) h += 12; }
  else if (!p && !t.zero && h >= 1 && h <= 7) h += 12;
  if (h === 24) { h = 0; shift = 1; }
  let until = '';
  if (t.until) {
    let [uh, um, sign, q, up] = t.until;
    um += Math.round((uh % 1) * 60); uh = Math.floor(uh);
    if (sign === 'και') um = MIN[q] ?? +q; else if (sign) { uh -= 1; um = 60 - (MIN[q] ?? +q); }
    if (uh < 12 && (['pm', 'night'].includes(PARTS[up]) || uh <= h)) uh += 12;
    until = uh <= 24 ? `έως ${pad(uh % 24)}:${pad(um)}` : '';
  }
  return { time: `${pad(h)}:${pad(t.mi)}`, shift, until };
}

// ---- Φράσεις
const LEAD = /^(?:και|επίσης|λοιπόν|θέλω|πρέπει|να|θα(?=\s+\S+[ωώ](?:\s|$))|έχω|έχει|(?:μετά|ύστερα)(?!\s+(?:το|τη|την|τον|τις|τα|τους|από)\s)|μην?\s+(?:το\s+|τα\s+)?ξεχάσ(?:ω|ει|εις)|θύμισέ μου|θυμήσου|ότι|πως|στις|την|καινούρ[γ]?ιο(?=\s+ραντεβού)|νέο(?=\s+ραντεβού)|(?:ένα|δύο|δυο|τρία|[1-9])(?=\s+ραντεβού)|ραντεβού(?=\s+στ))(?=\s|$)\s*/i;
const tidy = (x) => x.replace(/\s+/g, ' ').replace(/^[\s,·:;.–-]+|[\s,·:;.–-]+$/g, '');
const strip = (x) => { let s = tidy(x), was; do { was = s; s = s.replace(LEAD, '').replace(/^(ραντεβού)\s+(?:έχω|έχει)(?=\s|$)/i, '$1'); } while (s !== was); return s; };
const upper = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const PREP = /^(?:στο|στη|στην|στον|στου|στα|με|για|μαζι)(?=\s|$)/;
const HARD = /^(?:να|θα|μετα|υστερα|επισησ|εχω|εχει|πρεπει|θελω|μην?)(?=\s|$)/;
const FOR = /(?:^|\s)για(?:\s+(?:το|την?|τισ|τον|τα))?\s*$/;

/** Χωρίζει μια πρόταση σε λέξεις, ημερομηνίες, ώρες και τηλέφωνα, με τη σειρά που γράφτηκαν. */
function tokens(line, today) {
  const n = plain(line), s = scanner(n);
  s.each('(?:(?:τηλ|τηλεφωνο|κινητο|κιν)\\s*[:.\u2024]?\\s*)?(?<![\\d:.])((?:(?:\\+|00)30[\\s.-]?)?[26]\\d(?:[\\s.-]?\\d){8})(?!\\d)', (m) => ({ k: 'TEL', phone: line.slice(m.index + m[0].length - m[1].length, m.index + m[0].length).trim() }));
  findDates(s, today);
  findTimes(s, n);
  const timed = s.marks.some((x) => x.k === 'T');
  if (timed || !(MEDS.test(n) || MEASURE.test(n))) s.each(`(?:${L}(?:το|τα)\\s+|(?<=\u0001\\s?))${PART}${R}`, (m) => ({ k: 'P', part: m[1], text: line.slice(m.index, m.index + m[0].length) }));
  const out = [];
  const gap = (a, b) => {
    let at = a;
    const word = (x, y) => { const w = tidy(line.slice(x, y)); if (/[\p{L}\d]/u.test(w)) out.push({ k: 'W', w, blank: !strip(w) }); };
    for (const m of n.slice(a, b).matchAll(/(?<!\d),|,(?!\d)|(?<=^|[\s\u0001])και(?=\s|$)/g)) { word(at, a + m.index); out.push({ k: 'S', and: m[0] !== ',' }); at = a + m.index + m[0].length; }
    word(at, b);
  };
  let at = 0;
  for (const x of s.marks.sort((p, q) => p.a - q.a)) { gap(at, x.a); out.push({ ...x, text: line.slice(x.a, x.b) }); at = x.b; }
  gap(at, line.length);
  return out;
}

/** Συνεχόμενες ημερομηνίες και ώρες γίνονται ένα σύνολο: «Τρίτη και Πέμπτη στις 6», «στις 8 το πρωί και στις 8 το βράδυ». */
function groups(toks) {
  const out = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i], g = out.at(-1);
    if (!'DTP'.includes(t.k)) { out.push(t); continue; }
    const back = g?.k === 'S' ? out.at(-2) : g;
    if (back?.k === 'G') {
      const clash = (t.k !== 'P' && back.list.some((x) => x.k === 'T') && g.k === 'S');
      const before = out.slice(0, out.indexOf(back)).findLast((x) => x.k === 'W' && !x.blank);
      let j = i + 1;
      while (toks[j] && 'DTP'.includes(toks[j].k)) j++;
      const after = toks[j]?.k === 'W' && !toks[j].blank && !PREP.test(plain(toks[j].w));
      const split = (clash && before && after) || (t.k === 'P' && g.k === 'S' && after);
      if (!split) { if (g.k === 'S') out.pop(); back.list.push(t); back.text += ' ' + t.text; continue; }
    }
    out.push({ k: 'G', list: [t], text: t.text });
  }
  return out.map((g) => {
    if (g.k !== 'G') return g;
    const sets = [];
    let ds = [], ts = [], lead = '', every = '';
    for (const t of g.list) {
      if (t.k === 'D') { if (ts.length && ds.length) { sets.push({ ds, ts }); ds = []; ts = []; } ds.push(t.iso); if (t.part) lead = t.part; if (t.every) every = t.text; }
      else if (t.k === 'T') ts.push({ ...t, part: t.part || lead });
      else if (ts.length && !ts.at(-1).part) ts.at(-1).part = t.part; else lead = t.part;
    }
    sets.push({ ds, ts });
    const P = g.list.filter((t) => t.k === 'P');
    return { ...g, sets, lead, every, D: sets.some((x) => x.ds.length), T: sets.some((x) => x.ts.length), note: P.map((t) => t.text).join(' και ') };
  });
}

/** Ποια ώρα και ποια μέρα πάει με ποια δουλειά. */
function phrases(line, today) {
  const toks = groups(tokens(line, today)), items = [];
  const make = () => ({ words: [], sets: [], phone: '', part: '', note: '', every: '', first: '', text: '' });
  let cur = make(), sep = null;
  const push = () => { if (cur.words.length || cur.sets.length || cur.phone) items.push(cur); cur = make(); };
  const has = (k) => cur.sets.some((x) => x[k].length);
  const join = (g) => {
    if (!cur.sets.some((x) => x.ts.length)) cur.words.forEach((w) => { w.head = true; });
    if (!cur.sets.length) cur.sets = g.sets.map((x) => ({ ...x }));
    else if (g.D && !has('ds') && !g.T) cur.sets = cur.sets.map((x) => ({ ...x, ds: g.sets.flatMap((y) => y.ds) }));
    else if (g.T && !has('ts') && !g.D) cur.sets = cur.sets.map((x) => ({ ...x, ts: g.sets.flatMap((y) => y.ts) }));
    else cur.sets.push(...g.sets);
    cur.part ||= g.lead; cur.note ||= g.T || has('ts') ? '' : g.note; cur.every ||= g.every; cur.first ||= 'G';
    cur.words.forEach((w) => { w.old = true; });
  };
  toks.forEach((t, i) => {
    if (t.text) cur.text += ' ' + t.text;
    if (t.k === 'S') { sep = t; return; }
    if (t.k === 'TEL') { if (cur.phone) push(); cur.phone = t.phone; return; }
    if (t.k === 'W') {
      if (t.blank && !(HARD.test(plain(t.w)) && cur.words.length)) { sep = cur.words.length ? sep : null; return; }
      if (sep && cur.words.length && HARD.test(plain(t.w))) push();
      cur.first ||= 'W';
      if (!t.blank) cur.words.push({ w: t.w, sep: cur.words.length ? sep : null, old: false });
      cur.text += ' ' + t.w;
      sep = null;
      return;
    }
    const before = !!sep, next = toks[i + 1];
    sep = null;
    const follows = next?.k === 'W' && !next.blank && !PREP.test(plain(next.w));
    const words = cur.words, tail = words.filter((w) => !w.old);
    const start = () => { push(); cur.text = ' ' + t.text; join(t); };
    if (!words.length) return join(t);
    const clash = (t.T && has('ts')) || (t.D && has('ds')) || (!t.T && !t.D && (has('ts') || cur.part));
    if (!clash) return before && follows ? start() : join(t);
    if (FOR.test(plain(words.at(-1).w)) && !before) { words.push({ w: t.text, sep: null, old: false }); return; }
    const move = (from) => { const w = words.splice(from); push(); w[0].sep = null; cur.words = w; cur.first = 'W'; cur.text = w.map((x) => x.w).join(' ') + ' ' + t.text; join(t); };
    const fresh = tail.length && !PREP.test(plain(tail[0].w));
    if (!t.T && !t.D) { // σκέτο «το απόγευμα»
      if (before || follows) return start();
      cur.part ||= t.lead; cur.sets.forEach((x) => x.ts.forEach((c) => { c.part ||= t.lead; }));
      return;
    }
    if (follows) return cur.first === 'W' && fresh && !before ? move(words.length - tail.length) : start();
    const cut = tail.findLastIndex((w) => w.sep);
    if (!before && cut >= 0 && !PREP.test(plain(tail[cut].w))) return move(words.length - tail.length + cut);
    if (!before && fresh && tail.length < words.length) return move(words.length - tail.length);
    // «ραντεβού στις 10 με τον λογιστή και στις 1 με την Άννα»: δύο ραντεβού με κοινή αρχή
    const head = words.filter((w) => w.head);
    if (before && next?.k === 'W' && !next.blank && PREP.test(plain(next.w)) && head.length && head.length < words.length) {
      const again = head.map((w) => ({ ...w, old: true }));
      start(); cur.words = again; cur.first = 'W'; cur.text = again.map((w) => w.w).join(' ') + cur.text;
      return;
    }
    if (before || !t.D) { cur.sets.push(...t.sets); cur.words.forEach((w) => { w.old = true; }); return; }
    if (t.sets.some((x) => x.ds.some((d) => !cur.sets.some((c) => c.ds.includes(d))))) words.push({ w: t.text, sep: null, old: false });
    else if (t.T && !has('ts')) cur.sets = t.sets;
  });
  push();
  return items;
}

const CHAT = /^(?:καλημερα|καλησπερα|καληνυχτα|γεια|ευχαριστω|φιλακια)(?:\s+\S+){0,3}$/;
const NOPLACE = /(?:^|\s)(?:δωσ|δινω|στειλ|στελν|αφησ|χρωστα|βαλω|βαζω|πω|λεω|γραψω|απαντησ|θυμισ|μιλησ)[α-ω]*(?:\s|$)|^ευχ/;
function finish(p) {
  const rest = p.words.map((x, i) => (i && x.sep ? (x.sep.and ? ' και ' : ', ') : i ? ' ' : '') + x.w).join('');
  const all = plain(rest);
  const flags = {
    call: /τηλεφωνησ|τηλεφωνημα|τηλεφωνο(?:$|\s+(?:σ|με\s|τον?\s|την?\s))|παρ(?:ω|ε|ει)\s(?:\S+\s){0,4}τηλ|καλεσ(?:ω|ε)/.test(all),
    rem: /θυμ(?:η|ι)σ|ξεχασ|χαπι|ντεπον|σταγον|φαρμακ(?!ει)/.test(all + plain(p.text)),
    appt: /ραντεβου/.test(all),
    na: /(?<![α-ω])να\s/.test(plain(p.text) + ' ' + all),
  };
  const [first = '', ...more] = rest.split(/(?<!\d),|,(?!\d)/).map(tidy).filter(Boolean);
  let body = first, notes = more.join(', '), place = '';
  if (!flags.call && !NOPLACE.test(plain(first))) {
    const pm = body.match(/(?<![α-ωΑ-Ωά-ώ])(στο|στη|στην|στον|στου|στα)\s+(.+)$/i);
    if (pm) {
      let tail = pm[2], head = body.slice(0, pm.index);
      const last = tail.search(/\s(?:στο|στη|στην|στον|στου|στα)\s/i);
      if (last >= 0) { head += pm[1] + ' ' + tail.slice(0, last); tail = tail.slice(last).trim().replace(/^\S+\s+/, ''); }
      const who = tail.search(/\s(?:με|για)\s/i);
      if (who > 0) { head += tail.slice(who) + ' '; tail = tail.slice(0, who); }
      const h = plain(strip(head));
      // «ραντεβού στο Κολωνάκι» είναι μέρος, «ραντεβού στον οφθαλμίατρο» είναι ο τίτλος
      if (h && (h !== 'ραντεβου' || (!/^στον$/i.test(pm[1]) && /^[Α-ΩΆ-Ώ][α-ωά-ώΐΰ]/.test(tail))) && !/^\S*(?:ω|παμε|παει)$/.test(h) && !/\s(?:το|τα|την?|τον|τισ|τουσ|ενα|μια)\s|ευρω|€/.test(plain(tail))) { place = tidy(tail); body = head; }
    }
  }
  if (!place && notes) {
    const ad = notes.match(/(?:οδός\s+|λεωφ\S*\s+)?[Α-ΩΆ-Ώ][α-ωά-ώΐΰ]+\u2024?(?:\s[Α-ΩΆ-Ώ][α-ωά-ώΐΰ]+)?\s\d{1,3}(?!\d)(?!\s*(?:ευρώ|€))/);
    if (ad) { place = ad[0]; notes = tidy(notes.replace(ad[0], '').replace(/,\s*,/g, ',')); }
  }
  if (!place && notes && !flags.call) {
    const at = notes.match(/^(?:στο|στη|στην|στον)\s+([^,]+)(?:,\s*(.*))?$/i);
    if (at) { place = tidy(at[1]); notes = at[2] || ''; }
  }
  let title = strip(body).replace(/^(?:στον|στο|στη|στην|τον|την|τη)\s+/i, '').replace(/\s+(?:στον?|στην?|στα|με|για|και)$/i, '');
  if (/^(?:μην?\s+)?[α-ωά-ώ]+[ωώ](?=\s|$)/.test(title) && flags.na) title = 'Να ' + title;
  title = title.replace(/^(\S*(?:ίατρο|γιατρό))$/i, '$1ς');
  const dots = (x) => x.replaceAll(DOT, '.');
  return { flags, title: upper(dots(title)), place: upper(dots(place)), notes: dots(notes) };
}

function normalize(text) {
  return String(text).normalize('NFC').slice(0, 8000).replace(/[\u0001\u2024]/g, ' ')
    .replace(/(?<![α-ωά-ώ])π\.\s?μ\.?/gi, 'πμ').replace(/(?<![α-ωά-ώ])μ\.\s?μ\.?/gi, 'μμ')
    .replace(/([α-ωά-ώ])[μ]ισ[ηή](?![α-ωά-ώ])/gi, (m, a) => a + 'μισι').replace(/(?<![\d.,/])(\d{1,2})\s?μισ[ιίηή](?![α-ωά-ώ])/gi, '$1:30')
    // Συντομογραφία: γνωστή, ή σύντομη λέξη που τελειώνει σε σύμφωνο, όπως «Βασ.» και «Τετ.»
    .replace(/(?<![Α-Ωα-ωά-ώΆ-Ώ])(κα|κ|κος|δρ|τηλ|κιν|αρ|οδ|λεωφ|αγ|στρ|εθν|[Α-ΩΆ-Ώα-ωά-ώ]?[α-ωά-ώ]{0,3}[βγδζθκλμξπρστφχψσ])\.(?=\s*[\p{L}\d])/giu, (m, w) => (/^[Α-Ω]{2,}$/.test(w) ? m : w + DOT));
}

/**
 * @param {string} text  Το μήνυμα, όπως γράφτηκε ή ειπώθηκε.
 * @param {string} today Η σημερινή μέρα στην Ελλάδα, 'ΕΕΕΕ-ΜΜ-ΗΗ'.
 */
export function readMessage(text, today) {
  const out = [];
  let carry = today, held = null, lastP = null;
  const emit = (p) => {
    const { flags, title, place, notes } = finish(p);
    if (!title || (!p.sets.length && !p.phone && CHAT.test(plain(title))) || /^δεν (?:εχω|εχει|εχουμε) (?:τιποτα|κατι)/.test(plain(title))) return;
    let ds = [carry], ts = [];
    const slots = [];
    for (const x of p.sets.length ? p.sets : [{ ds: [], ts: [] }]) {
      if (x.ds.length) ds = x.ds;
      if (x.ts.length) ts = x.ts;
      for (const d of new Set(ds)) for (const t of ts.length ? ts : [null]) slots.push(t ? { d, ...clockOf(t, p.part) } : { d, time: '', shift: 0, until: '' });
    }
    carry = slots[0].d;
    const seen = new Set(), from = out.length;
    slots.forEach((s, i) => {
      const date = addDays(s.d, s.shift), key = date + s.time;
      if (seen.has(key) || out.length >= 30) return;
      seen.add(key);
      const type = flags.call ? 'call' : flags.rem ? 'rem' : flags.appt || (s.time && !/^(?:να\s+)?(?:μην?\s+)?(?:παρω|αγορασω|πληρωσω|πλυνω|ποτισω|μαγειρεψω)/.test(plain(title))) ? 'appt' : 'task';
      const extra = [notes, p.every && upper(p.every), !s.time && p.note && upper(p.note), s.until].filter(Boolean).join(', ');
      out.push({ src: tidy(p.text).replaceAll(DOT, '.') + (i ? ` #${i + 1}` : ''), type, title: title.slice(0, 200), date, time: s.time, place: place.slice(0, 200), phone: p.phone.slice(0, 40), notes: extra.slice(0, 1000), reminder: defaultReminder(type, s.time) });
    });
    lastP = { p, from, to: out.length };
  };
  const said = normalize(text).replace(/(^|[\n.!;,]\s*)(?:[^\s,.!;]+\s+){0,3}(?:γράψε|σημείωσε|βάλε|πες)\s+(?:μου\s+)?(?:ότι|πως)\s+/gi, '$1');
  for (const line of said.split(/[\n;•]+/)) {
    let fromLine = false;
    for (const g of line.split(/[.!?](?=\s|$)/).map((x) => x.trim().replace(/^[-*–]\s*/, '')).filter((x) => /[\p{L}\d]/u.test(x))) {
      for (const p of phrases(g, today)) {
        const D = p.sets.some((x) => x.ds.length), T = p.sets.some((x) => x.ts.length);
        if (!p.words.length) {
          const bare = lastP && !lastP.p.sets.length;
          if (!D && !T) { if (p.phone && lastP && !lastP.p.phone) { lastP.p.phone = p.phone; for (const x of out.slice(lastP.from, lastP.to)) x.phone = p.phone; } else if (p.phone) held = { ...p, sets: held?.sets ?? [] }; }
          else if (fromLine && bare && T) { out.length = lastP.from; lastP.p.sets = p.sets; lastP.p.phone ||= p.phone; emit(lastP.p); }
          else if (T) held = p; else carry = p.sets.flatMap((x) => x.ds)[0]; // σκέτη ημερομηνία: τίτλος μέρας
          continue;
        }
        if (held) { if (!T) p.sets = D ? p.sets.map((x) => ({ ...x, ts: held.sets.flatMap((y) => y.ts) })) : held.sets; p.phone ||= held.phone; p.part ||= held.part; held = null; }
        emit(p);
        fromLine = true;
      }
    }
  }
  return out;
}
