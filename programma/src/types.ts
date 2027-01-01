export interface Env {
  DB: D1Database;
  AI: Ai;
  ASSETS: Fetcher;
  /** π.χ. xxxx.cloudflareaccess.com */
  TEAM_DOMAIN?: string;
  /** Το Application Audience (AUD) από το Cloudflare Access */
  ACCESS_AUD?: string;
  OWNER_EMAIL?: string;
  /** Ένα ή περισσότερα, χωρισμένα με κόμμα */
  MEMBER_EMAILS?: string;
  ANTHROPIC_API_KEY?: string;
  ANTHROPIC_BASE_URL?: string;
  CLAUDE_MODEL?: string;
  OPENAI_API_KEY?: string;
  OPENAI_MODEL?: string;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  PHOTO_DAILY_LIMIT?: string;
  /** Μόνο για τις δοκιμές: πόσο περιμένει ανάμεσα σε δύο ελέγχους */
  PHOTO_WAIT_MS?: string;
  /** Ολόκληρο το JSON του service account */
  GOOGLE_SERVICE_ACCOUNT?: string;
  GOOGLE_CALENDAR_ID?: string;
  /** Μόνο για δοκιμές στον υπολογιστή. Ισχύει μόνο σε localhost. */
  DEV_EMAIL?: string;
}

export type Role = 'owner' | 'member';
export type Actor = Role | 'calendar';
export type Origin = 'text' | 'voice' | 'photo' | 'form' | 'calendar';
export type Action = 'create' | 'edit' | 'done' | 'undone' | 'delete' | 'restore' | 'calendar';

export interface Fields {
  type: 'appt' | 'call' | 'task' | 'rem';
  title: string;
  date: string;
  time: string;
  place: string;
  phone: string;
  notes: string;
  reminder: 'none' | 'at' | 'h1' | 'morning';
}
export interface Snapshot extends Fields { done: number; deleted: number; minutes: number }
export interface Row extends Snapshot {
  id: string; version: number; batch_id: string; origin: Origin;
  remind_at: string; reminded_at: string;
  gcal_id: string; gcal_etag: string; synced: number; tried: number; allday: number;
  created_at: string; created_by: string; updated_at: string;
}

/** Λάθος που το μήνυμά του μπορεί να το δει όποιος χρησιμοποιεί το site. */
export class Problem extends Error {
  /** true όταν το AI έχει ήδη χρεώσει (ή μπορεί να έχει χρεώσει), οπότε η χρήση μετράει στο όριο */
  billed = false;
  constructor(readonly status: number, message: string, readonly extra: Record<string, unknown> = {}) { super(message); }
  paid(): this { this.billed = true; return this; }
}
