-- Η τρέχουσα εικόνα κάθε καταχώρισης.
CREATE TABLE entries (
  id          TEXT PRIMARY KEY,               -- 32 δεκαεξαδικά. Είναι και το id του συμβάντος στο Google Calendar.
  version     INTEGER NOT NULL,
  batch_id    TEXT NOT NULL,
  origin      TEXT NOT NULL,                  -- text | voice | photo | form | calendar
  type        TEXT NOT NULL,                  -- appt | call | task | rem
  title       TEXT NOT NULL,
  date        TEXT NOT NULL,                  -- ΕΕΕΕ-ΜΜ-ΗΗ, ώρα Ελλάδας
  time        TEXT NOT NULL DEFAULT '',       -- ΩΩ:ΛΛ ή κενό
  place       TEXT NOT NULL DEFAULT '',
  phone       TEXT NOT NULL DEFAULT '',
  notes       TEXT NOT NULL DEFAULT '',
  reminder    TEXT NOT NULL DEFAULT 'none',   -- none | at | h1 | morning
  done        INTEGER NOT NULL DEFAULT 0,
  deleted     INTEGER NOT NULL DEFAULT 0,
  minutes     INTEGER NOT NULL DEFAULT 60,    -- διάρκεια στο ημερολόγιο
  remind_at   TEXT NOT NULL DEFAULT '',       -- ΕΕΕΕ-ΜΜ-ΗΗTΩΩ:ΛΛ, ώρα Ελλάδας
  reminded_at TEXT NOT NULL DEFAULT '',       -- το remind_at που έχει ήδη σταλεί
  gcal_id     TEXT NOT NULL DEFAULT '',       -- κενό όσο δεν υπάρχει στο Google Calendar
  gcal_etag   TEXT NOT NULL DEFAULT '',
  synced      INTEGER NOT NULL DEFAULT 0,     -- η τελευταία έκδοση που πέρασε στο Google Calendar
  created_at  TEXT NOT NULL,
  created_by  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX entries_date ON entries (date) WHERE deleted = 0;
CREATE INDEX entries_batch ON entries (batch_id);
CREATE INDEX entries_remind ON entries (remind_at) WHERE deleted = 0 AND done = 0 AND remind_at <> '';
CREATE UNIQUE INDEX entries_gcal ON entries (gcal_id) WHERE gcal_id <> '';

-- Κάθε αλλαγή, για πάντα. Τίποτα δεν σβήνεται και τίποτα δεν ξαναγράφεται.
CREATE TABLE revisions (
  entry_id TEXT NOT NULL,
  version  INTEGER NOT NULL,
  action   TEXT NOT NULL,                     -- create | edit | done | undone | delete | restore | calendar
  data     TEXT NOT NULL,                     -- JSON με όλα τα πεδία, όπως έγιναν
  at       TEXT NOT NULL,
  by       TEXT NOT NULL,
  PRIMARY KEY (entry_id, version)
) WITHOUT ROWID;
CREATE TRIGGER revisions_no_update BEFORE UPDATE ON revisions BEGIN SELECT RAISE(ABORT, 'Το ιστορικό δεν αλλάζει'); END;
CREATE TRIGGER revisions_no_delete BEFORE DELETE ON revisions BEGIN SELECT RAISE(ABORT, 'Το ιστορικό δεν σβήνεται'); END;

-- Το αρχικό μήνυμα κάθε καταχώρισης (κείμενο, απομαγνητοφώνηση ή ό,τι διαβάστηκε στο χαρτί).
CREATE TABLE intakes (
  id     TEXT PRIMARY KEY,
  origin TEXT NOT NULL,
  text   TEXT NOT NULL,
  at     TEXT NOT NULL,
  by     TEXT NOT NULL
);

-- Ημερήσια όρια για ό,τι κοστίζει.
CREATE TABLE usage (day TEXT NOT NULL, kind TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, kind));

-- Συσκευές που δέχονται υπενθυμίσεις.
CREATE TABLE devices (
  endpoint TEXT PRIMARY KEY,
  p256dh   TEXT NOT NULL,
  auth     TEXT NOT NULL,
  by       TEXT NOT NULL,
  at       TEXT NOT NULL
);

-- Ό,τι φτιάχνει μόνο του το site (κλειδιά για τις υπενθυμίσεις).
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
