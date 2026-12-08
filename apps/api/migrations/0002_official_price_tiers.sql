-- The bazaar's official price tiers. Codes are immutable and never reused.
-- (The example tiers of phase 1 do not exist here.)
UPDATE meta SET value = value + 1 WHERE key = 'seq';
INSERT INTO price_tiers (id, code, label, price_cents, color_key, active, sort_order, is_example, created_at, updated_at, server_seq) VALUES
  ('tier-bz001', 'BZ001', 'R$ 5',  500,  'blue',   1, 1, 0, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z', (SELECT value FROM meta WHERE key = 'seq')),
  ('tier-bz002', 'BZ002', 'R$ 10', 1000, 'red',    1, 2, 0, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z', (SELECT value FROM meta WHERE key = 'seq')),
  ('tier-bz003', 'BZ003', 'R$ 15', 1500, 'green',  1, 3, 0, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z', (SELECT value FROM meta WHERE key = 'seq')),
  ('tier-bz004', 'BZ004', 'R$ 20', 2000, 'purple', 1, 4, 0, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z', (SELECT value FROM meta WHERE key = 'seq')),
  ('tier-bz005', 'BZ005', 'R$ 30', 3000, 'orange', 1, 5, 0, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z', (SELECT value FROM meta WHERE key = 'seq'));
UPDATE meta SET value = (SELECT value FROM meta WHERE key = 'seq') WHERE key = 'config_seq';
