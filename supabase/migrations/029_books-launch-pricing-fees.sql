-- 029: Faisal Books launch — delivery fees, "New / sealed" condition,
-- suggested price, popularity data, admin settings.
--
-- ADDITIVE ONLY (Hamzah's launch conditions, 2026-12-12):
--   * nothing renamed or dropped; existing books and orders keep every value
--   * new columns are nullable or have safe defaults
--   * the two condition CHECKs are WIDENED (adds 'New'); every existing value
--     stays valid
--   * create_book_order() is NOT changed — the order API writes the fee onto
--     the new order row right after creating it
-- Safe to re-run.

-- ── 0. Backup copies taken right now (run this file once = one snapshot) ──
-- Restore = copy rows back from these. They are service-role only (RLS on,
-- no policies), like every other books table.
CREATE TABLE IF NOT EXISTS backup_20261212_book_items       AS SELECT * FROM book_items;
CREATE TABLE IF NOT EXISTS backup_20261212_book_orders      AS SELECT * FROM book_orders;
CREATE TABLE IF NOT EXISTS backup_20261212_book_order_items AS SELECT * FROM book_order_items;
ALTER TABLE backup_20261212_book_items       ENABLE ROW LEVEL SECURITY;
ALTER TABLE backup_20261212_book_orders      ENABLE ROW LEVEL SECURITY;
ALTER TABLE backup_20261212_book_order_items ENABLE ROW LEVEL SECURITY;

-- ── 1. "New / sealed" condition (stored as 'New') ──
ALTER TABLE book_items DROP CONSTRAINT IF EXISTS book_items_worker_grade_check;
ALTER TABLE book_items ADD CONSTRAINT book_items_worker_grade_check
  CHECK (worker_condition_grade IN ('New', 'Excellent', 'Good', 'Fair'));
ALTER TABLE book_items DROP CONSTRAINT IF EXISTS book_items_admin_grade_check;
ALTER TABLE book_items ADD CONSTRAINT book_items_admin_grade_check
  CHECK (admin_condition_grade IS NULL OR admin_condition_grade IN ('New', 'Excellent', 'Good', 'Fair'));

-- ── 2. Pricing + popularity facts on each book ──
ALTER TABLE book_items ADD COLUMN IF NOT EXISTS worker_list_price_aed  integer;  -- "price on sticker / new price"
ALTER TABLE book_items ADD COLUMN IF NOT EXISTS worker_format          text;     -- Paperback / Hardcover when lookup has none
ALTER TABLE book_items ADD COLUMN IF NOT EXISTS keep_in_store_override boolean NOT NULL DEFAULT false;
ALTER TABLE book_items ADD COLUMN IF NOT EXISTS lookup_format          text;
ALTER TABLE book_items ADD COLUMN IF NOT EXISTS lookup_list_price_aed  numeric;
ALTER TABLE book_items ADD COLUMN IF NOT EXISTS lookup_ratings_count   integer;  -- Google Books ratingsCount
ALTER TABLE book_items ADD COLUMN IF NOT EXISTS lookup_want_to_read    integer;  -- Open Library want-to-read
ALTER TABLE book_items ADD COLUMN IF NOT EXISTS suggested_price_aed    integer;  -- null = keep in store
ALTER TABLE book_items ADD COLUMN IF NOT EXISTS suggested_reason       text;
ALTER TABLE book_items ADD COLUMN IF NOT EXISTS keep_in_store          boolean NOT NULL DEFAULT false;
ALTER TABLE book_items ADD COLUMN IF NOT EXISTS popular                boolean NOT NULL DEFAULT false;
ALTER TABLE book_items ADD COLUMN IF NOT EXISTS popular_reason         text;
ALTER TABLE book_items ADD COLUMN IF NOT EXISTS admin_popular          boolean;  -- admin toggle; null = use automatic
ALTER TABLE book_items ADD COLUMN IF NOT EXISTS published_popular      boolean NOT NULL DEFAULT false;
ALTER TABLE book_items ADD COLUMN IF NOT EXISTS admin_removed_reason   text;

-- ── 3. Delivery fee on orders (null on every existing order = untouched) ──
ALTER TABLE book_orders ADD COLUMN IF NOT EXISTS delivery_fee_aed integer;
ALTER TABLE book_orders ADD COLUMN IF NOT EXISTS total_aed        integer;

-- ── 4. Admin-editable settings (one row per key) ──
CREATE TABLE IF NOT EXISTS book_settings (
  key        text PRIMARY KEY,
  value      jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text
);
ALTER TABLE book_settings ENABLE ROW LEVEL SECURITY;  -- service role only
REVOKE ALL ON book_settings FROM anon, authenticated;

INSERT INTO book_settings (key, value) VALUES
  ('delivery', '{"fees": {"Ajman": 20, "Sharjah": 25, "Dubai": 25, "Abu Dhabi": 25, "Al Ain": 25, "Umm Al Quwain": 25, "Ras Al Khaimah": 25, "Fujairah": 25}, "free_threshold": 200}'),
  ('pricing',  '{"max_without_approval": 40}'),
  ('popular',  '{"enabled": false, "min_google_ratings": 1000, "min_want_to_read": 500}')
ON CONFLICT (key) DO NOTHING;
