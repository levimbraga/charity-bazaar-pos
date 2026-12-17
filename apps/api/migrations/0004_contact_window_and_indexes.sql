-- Fewer rows written. The free plan of D1 allows 100,000 rows written a day per
-- ACCOUNT (staging and production share it), and every index touched counts as
-- one more row.
--
-- 1. The contact window (apps/api/src/repo.ts): the terminals record their
--    contact only while somebody looks at how they stand (closing screen,
--    panel). Before, every sync cycle wrote one row, about 7,500 a day.
--    Times in milliseconds since 1970; 0 = never opened.
INSERT INTO meta (key, value) VALUES ('contact_since', 0), ('contact_until', 0);

-- 2. No query filters or sorts the history by time (the panel pages it by id):
--    this index only cost one more row for every entry (each cancellation, login,
--    pairing...). Every other index is used by a query: see notes/decisions.md.
DROP INDEX idx_audit_at;

-- 3. Pieces and payments of a sale: the key (sale_id, position) was a hidden
--    index next to the table, so each piece wrote two rows. WITHOUT ROWID makes
--    the key the table itself: one row per piece, and the reads (always by
--    sale_id) use the same key as before. Same columns, same checks.
CREATE TABLE sale_items_new (
  sale_id     TEXT NOT NULL REFERENCES sales (id),
  position    INTEGER NOT NULL,
  id          TEXT NOT NULL,
  tier_id     TEXT,
  label       TEXT NOT NULL,
  price_cents INTEGER NOT NULL CHECK (price_cents > 0),
  qty         INTEGER NOT NULL CHECK (qty >= 1),
  PRIMARY KEY (sale_id, position)
) WITHOUT ROWID;
INSERT INTO sale_items_new (sale_id, position, id, tier_id, label, price_cents, qty)
  SELECT sale_id, position, id, tier_id, label, price_cents, qty FROM sale_items;
DROP TABLE sale_items;
ALTER TABLE sale_items_new RENAME TO sale_items;

CREATE TABLE payments_new (
  sale_id        TEXT NOT NULL REFERENCES sales (id),
  position       INTEGER NOT NULL,
  id             TEXT NOT NULL,
  method         TEXT NOT NULL CHECK (method IN ('cash', 'debit', 'credit', 'pix')),
  amount_cents   INTEGER NOT NULL CHECK (amount_cents > 0),
  received_cents INTEGER CHECK (received_cents IS NULL OR received_cents >= 0),
  change_cents   INTEGER CHECK (change_cents IS NULL OR change_cents >= 0),
  PRIMARY KEY (sale_id, position)
) WITHOUT ROWID;
INSERT INTO payments_new (sale_id, position, id, method, amount_cents, received_cents, change_cents)
  SELECT sale_id, position, id, method, amount_cents, received_cents, change_cents FROM payments;
DROP TABLE payments;
ALTER TABLE payments_new RENAME TO payments;
