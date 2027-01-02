import { addDays } from '../public/parser.js';

const fmt = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Athens', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** 'ΕΕΕΕ-ΜΜ-ΗΗTΩΩ:ΛΛ' στην Ελλάδα */
export const athens = (at: Date = new Date()): string => fmt.format(at).replace(' ', 'T');
export const todayInAthens = (at?: Date): string => athens(at).slice(0, 10);

/** Προσθέτει λεπτά σε τοπική ώρα, χωρίς να ανακατεύει ζώνες. */
export function shiftMinutes(date: string, time: string, minutes: number): { date: string; time: string } {
  const total = Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) + minutes;
  const inDay = ((total % 1440) + 1440) % 1440;
  const pad = (n: number) => String(n).padStart(2, '0');
  return { date: addDays(date, Math.floor(total / 1440)), time: `${pad(Math.floor(inDay / 60))}:${pad(inDay % 60)}` };
}

const MORNING = '08:00';
export function remindAt(f: { date: string; time: string; reminder: string }): string {
  const join = (x: { date: string; time: string }) => `${x.date}T${x.time}`;
  if (f.reminder === 'none') return '';
  if (f.reminder === 'morning' && (!f.time || f.time > MORNING)) return `${f.date}T${MORNING}`;
  if (!f.time) return '';
  return f.reminder === 'at' ? join(f) : join(shiftMinutes(f.date, f.time, -60));
}
