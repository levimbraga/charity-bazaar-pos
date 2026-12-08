-- Caixa do Bazar - schema of the central database (Cloudflare D1 / SQLite).
-- Money is always INTEGER cents. Dates are ISO-8601 UTC text.
-- `server_seq` is a growing integer given by the server on every write of a
-- synchronised row; terminals use it as the cursor of what they have already read.

CREATE TABLE meta (
  key   TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);
-- seq: last server_seq handed out. config_seq: server_seq of the last change
-- to price tiers, terminals or shared settings.
INSERT INTO meta (key, value) VALUES ('seq', 0), ('config_seq', 0);

CREATE TABLE terminals (
  id             TEXT PRIMARY KEY,
  name           TEXT NOT NULL,
  short_code     TEXT NOT NULL UNIQUE,
  token_hash     TEXT NOT NULL UNIQUE,
  active         INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  paired_at      TEXT NOT NULL,
  deactivated_at TEXT,
  last_seen_at   TEXT,
  pending_count  INTEGER NOT NULL DEFAULT 0 CHECK (pending_count >= 0),
  left_at        TEXT
);

CREATE TABLE pairing_codes (
  code_hash           TEXT PRIMARY KEY,
  created_at          TEXT NOT NULL,
  expires_at          TEXT NOT NULL,
  used_at             TEXT,
  used_by_terminal_id TEXT
);

CREATE TABLE price_tiers (
  id          TEXT PRIMARY KEY,
  code        TEXT NOT NULL UNIQUE,
  label       TEXT NOT NULL,
  price_cents INTEGER NOT NULL CHECK (price_cents > 0),
  color_key   TEXT NOT NULL,
  active      INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  sort_order  INTEGER NOT NULL,
  is_example  INTEGER NOT NULL DEFAULT 0 CHECK (is_example IN (0, 1)),
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  server_seq  INTEGER NOT NULL
);

CREATE TABLE cash_days (
  id                    TEXT PRIMARY KEY,           -- day-YYYY-MM-DD (São Paulo)
  day_key               TEXT NOT NULL,              -- YYYY-MM-DD, for month queries
  opening_float_cents   INTEGER NOT NULL CHECK (opening_float_cents >= 0),
  opened_by             TEXT NOT NULL,
  opened_at             TEXT NOT NULL,              -- terminal clock
  opened_by_terminal_id TEXT NOT NULL,
  received_at           TEXT NOT NULL,              -- server clock
  closed_at             TEXT,                       -- server clock
  closed_by             TEXT,
  closed_by_terminal_id TEXT,                       -- NULL = closed from the admin panel
  counted_cash_cents    INTEGER CHECK (counted_cash_cents IS NULL OR counted_cash_cents >= 0),
  card_machine_totals   TEXT NOT NULL DEFAULT '[]', -- JSON [{label, totalCents}]
  pix_checked_cents     INTEGER CHECK (pix_checked_cents IS NULL OR pix_checked_cents >= 0),
  closing_notes         TEXT NOT NULL DEFAULT '',
  recounts              INTEGER NOT NULL DEFAULT 0,
  forced_close          INTEGER NOT NULL DEFAULT 0 CHECK (forced_close IN (0, 1)),
  closing_summary       TEXT,                       -- JSON snapshot of the summary at closing time
  server_seq            INTEGER NOT NULL
);
CREATE INDEX idx_cash_days_day_key ON cash_days (day_key);
CREATE INDEX idx_cash_days_seq ON cash_days (server_seq);

-- Every "open the day" a terminal sent. The first one creates the day; the
-- others are kept so that a different opening float shows up at closing.
CREATE TABLE cash_day_openings (
  op_id               TEXT PRIMARY KEY,
  cash_day_id         TEXT NOT NULL REFERENCES cash_days (id),
  terminal_id         TEXT NOT NULL,
  opening_float_cents INTEGER NOT NULL CHECK (opening_float_cents >= 0),
  opened_by           TEXT NOT NULL,
  opened_at           TEXT NOT NULL,
  received_at         TEXT NOT NULL
);
CREATE INDEX idx_openings_day ON cash_day_openings (cash_day_id);

CREATE TABLE sales (
  id                       TEXT PRIMARY KEY,        -- UUID created by the terminal
  cash_day_id              TEXT NOT NULL REFERENCES cash_days (id),
  terminal_id              TEXT NOT NULL REFERENCES terminals (id),
  terminal_code            TEXT NOT NULL,
  number                   INTEGER NOT NULL CHECK (number >= 1),
  operator_name            TEXT NOT NULL,
  total_cents              INTEGER NOT NULL CHECK (total_cents > 0),
  item_count               INTEGER NOT NULL CHECK (item_count >= 1),
  status                   TEXT NOT NULL CHECK (status IN ('completed', 'cancelled')),
  cancelled_at             TEXT,
  cancel_reason            TEXT,
  cancelled_by_terminal_id TEXT,
  cancelled_by_operator    TEXT,
  late_after_close         INTEGER NOT NULL DEFAULT 0 CHECK (late_after_close IN (0, 1)),
  created_at               TEXT NOT NULL,           -- terminal clock
  received_at              TEXT NOT NULL,           -- server clock
  updated_at               TEXT NOT NULL,
  server_seq               INTEGER NOT NULL
);
CREATE INDEX idx_sales_day ON sales (cash_day_id);
CREATE INDEX idx_sales_seq ON sales (server_seq);

-- Items and payments are immutable children of a sale: they travel with it and
-- need no server_seq of their own. (sale_id, position) is the key, so a client
-- can never collide with another sale's rows.
CREATE TABLE sale_items (
  sale_id     TEXT NOT NULL REFERENCES sales (id),
  position    INTEGER NOT NULL,
  id          TEXT NOT NULL,
  tier_id     TEXT,
  label       TEXT NOT NULL,
  price_cents INTEGER NOT NULL CHECK (price_cents > 0),
  qty         INTEGER NOT NULL CHECK (qty >= 1),
  PRIMARY KEY (sale_id, position)
);

CREATE TABLE payments (
  sale_id        TEXT NOT NULL REFERENCES sales (id),
  position       INTEGER NOT NULL,
  id             TEXT NOT NULL,
  method         TEXT NOT NULL CHECK (method IN ('cash', 'debit', 'credit', 'pix')),
  amount_cents   INTEGER NOT NULL CHECK (amount_cents > 0),
  received_cents INTEGER CHECK (received_cents IS NULL OR received_cents >= 0),
  change_cents   INTEGER CHECK (change_cents IS NULL OR change_cents >= 0),
  PRIMARY KEY (sale_id, position)
);

CREATE TABLE cash_movements (
  id               TEXT PRIMARY KEY,
  cash_day_id      TEXT NOT NULL REFERENCES cash_days (id),
  terminal_id      TEXT NOT NULL REFERENCES terminals (id),
  terminal_code    TEXT NOT NULL,
  type             TEXT NOT NULL CHECK (type IN ('withdrawal', 'deposit')),
  amount_cents     INTEGER NOT NULL CHECK (amount_cents > 0),
  reason           TEXT NOT NULL,
  operator_name    TEXT NOT NULL,
  late_after_close INTEGER NOT NULL DEFAULT 0 CHECK (late_after_close IN (0, 1)),
  created_at       TEXT NOT NULL,
  received_at      TEXT NOT NULL,
  server_seq       INTEGER NOT NULL
);
CREATE INDEX idx_movements_day ON cash_movements (cash_day_id);
CREATE INDEX idx_movements_seq ON cash_movements (server_seq);

CREATE TABLE admin_sessions (
  token_hash TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

-- Failed logins and failed pairing attempts, for rate limiting.
CREATE TABLE login_attempts (
  id   INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('login', 'pair')),
  ip   TEXT NOT NULL,
  at   TEXT NOT NULL
);
CREATE INDEX idx_login_attempts ON login_attempts (kind, at);

CREATE TABLE audit_log (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  at     TEXT NOT NULL,
  actor  TEXT NOT NULL,   -- 'admin', a terminal id or 'system'
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX idx_audit_at ON audit_log (at);

-- key/value. Secret keys (admin password hash) never leave the server.
CREATE TABLE settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
