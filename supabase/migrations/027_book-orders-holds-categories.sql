-- =====================================================================
-- 027 — Books: orders + 12-hour holds, multiple categories, admin ISBN
-- (2026-12-12, Hamzah feedback after first live uploads)
-- =====================================================================
-- 1. A checkout now creates a book_orders row and HOLDS every book in it
--    (book_items.status = 'held') for 12 hours. Held books disappear from
--    the public site (anon RLS only reads status='published'). Admin can
--    complete (→ sold), cancel (→ back on sale) or extend the hold.
-- 2. Expired holds are released lazily by release_expired_book_holds(),
--    called by the public pages, the admin API and every new order — no
--    cron needed (Vercel Hobby only allows a daily cron).
-- 3. create_book_order() locks the books (FOR UPDATE) so two customers
--    can never hold the same one-of-one copy.
-- 4. Books can sit in several categories: *_categories text[] (first =
--    primary). published_category stays as the primary for old readers.
-- 5. admin_isbn lets an admin correct a misread ISBN (worker_* is never
--    overwritten).
-- Safe to re-run.
-- =====================================================================

-- ---- book_items -----------------------------------------------------
ALTER TABLE book_items DROP CONSTRAINT IF EXISTS book_items_status_check;
ALTER TABLE book_items ADD CONSTRAINT book_items_status_check
  CHECK (status IN ('processing', 'pending', 'published', 'held', 'sold', 'archived'));

ALTER TABLE book_items ADD COLUMN IF NOT EXISTS admin_isbn            text;
ALTER TABLE book_items ADD COLUMN IF NOT EXISTS ai_categories         text[];
ALTER TABLE book_items ADD COLUMN IF NOT EXISTS admin_categories      text[];
ALTER TABLE book_items ADD COLUMN IF NOT EXISTS published_categories  text[];
ALTER TABLE book_items ADD COLUMN IF NOT EXISTS held_until            timestamptz;
ALTER TABLE book_items ADD COLUMN IF NOT EXISTS held_order_id         uuid;

UPDATE book_items SET published_categories = ARRAY[published_category]
  WHERE published_category IS NOT NULL AND published_categories IS NULL;
UPDATE book_items SET ai_categories = ARRAY[ai_category]
  WHERE ai_category IS NOT NULL AND ai_categories IS NULL;

-- Safety net: any row that gets a primary category but no category list
-- (e.g. approved by older code during the deploy window) gets [primary].
CREATE OR REPLACE FUNCTION book_items_fill_categories()
RETURNS trigger AS $$
BEGIN
  IF NEW.published_category IS NOT NULL AND (NEW.published_categories IS NULL OR cardinality(NEW.published_categories) = 0) THEN
    NEW.published_categories := ARRAY[NEW.published_category];
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS book_items_fill_categories ON book_items;
CREATE TRIGGER book_items_fill_categories
  BEFORE INSERT OR UPDATE ON book_items
  FOR EACH ROW EXECUTE FUNCTION book_items_fill_categories();

CREATE INDEX IF NOT EXISTS book_items_published_categories_idx
  ON book_items USING gin (published_categories);

CREATE INDEX IF NOT EXISTS book_items_held_idx
  ON book_items (held_order_id) WHERE status = 'held';

-- ---- orders ---------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS book_order_no_seq START 1001;

CREATE TABLE IF NOT EXISTS book_orders (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_no         text NOT NULL UNIQUE DEFAULT ('FB-' || nextval('book_order_no_seq')),
  status           text NOT NULL DEFAULT 'pending',
  customer_name    text NOT NULL,
  customer_phone   text NOT NULL,
  method           text NOT NULL,
  emirate          text,
  area             text,
  note             text,
  subtotal_aed     integer NOT NULL,
  item_count       integer NOT NULL,
  source_code      text,
  hold_expires_at  timestamptz NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  closed_at        timestamptz,
  closed_by        text,
  CONSTRAINT book_orders_status_check CHECK (status IN ('pending', 'completed', 'cancelled', 'expired')),
  CONSTRAINT book_orders_method_check CHECK (method IN ('delivery', 'pickup'))
);

CREATE INDEX IF NOT EXISTS book_orders_status_idx ON book_orders (status, created_at DESC);
CREATE INDEX IF NOT EXISTS book_orders_expiry_idx ON book_orders (hold_expires_at) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS book_order_items (
  order_id   uuid NOT NULL REFERENCES book_orders(id) ON DELETE CASCADE,
  book_id    uuid NOT NULL REFERENCES book_items(id),
  title      text,
  slug       text,
  price_aed  integer NOT NULL,
  PRIMARY KEY (order_id, book_id)
);

ALTER TABLE book_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE book_order_items ENABLE ROW LEVEL SECURITY;
-- No policies: service-role only (customer names + phone numbers).

-- ---- release expired holds -----------------------------------------
CREATE OR REPLACE FUNCTION release_expired_book_holds()
RETURNS integer
LANGUAGE plpgsql
AS $$
DECLARE
  released integer := 0;
BEGIN
  WITH expired AS (
    UPDATE book_orders
       SET status = 'expired', closed_at = now(), closed_by = 'system', updated_at = now()
     WHERE status = 'pending' AND hold_expires_at < now()
    RETURNING id
  )
  UPDATE book_items b
     SET status = 'published', held_until = NULL, held_order_id = NULL
    FROM expired e
   WHERE b.held_order_id = e.id AND b.status = 'held';
  GET DIAGNOSTICS released = ROW_COUNT;
  RETURN released;
END;
$$;

-- ---- create an order + hold its books, atomically -------------------
CREATE OR REPLACE FUNCTION create_book_order(
  p_book_ids   uuid[],
  p_name       text,
  p_phone      text,
  p_method     text,
  p_emirate    text,
  p_area       text,
  p_note       text,
  p_source     text,
  p_hold_hours integer DEFAULT 12
)
RETURNS jsonb
LANGUAGE plpgsql
AS $$
DECLARE
  v_ids         uuid[];
  v_unavailable uuid[];
  v_order_id    uuid;
  v_order_no    text;
  v_expires     timestamptz := now() + make_interval(hours => p_hold_hours);
  v_subtotal    integer;
  v_count       integer;
BEGIN
  PERFORM release_expired_book_holds();

  SELECT array_agg(DISTINCT x) INTO v_ids FROM unnest(p_book_ids) AS x;
  IF v_ids IS NULL OR array_length(v_ids, 1) = 0 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'empty_cart');
  END IF;

  -- Lock the rows so two checkouts can't hold the same copy.
  PERFORM 1 FROM book_items WHERE id = ANY(v_ids) FOR UPDATE;

  SELECT array_agg(i) INTO v_unavailable
    FROM unnest(v_ids) AS i
   WHERE NOT EXISTS (SELECT 1 FROM book_items b WHERE b.id = i AND b.status = 'published');

  IF v_unavailable IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'unavailable', 'unavailable', to_jsonb(v_unavailable));
  END IF;

  SELECT sum(published_price_aed), count(*) INTO v_subtotal, v_count
    FROM book_items WHERE id = ANY(v_ids);

  INSERT INTO book_orders (customer_name, customer_phone, method, emirate, area, note,
                           subtotal_aed, item_count, source_code, hold_expires_at)
  VALUES (p_name, p_phone, p_method, p_emirate, p_area, p_note, v_subtotal, v_count, p_source, v_expires)
  RETURNING id, order_no INTO v_order_id, v_order_no;

  INSERT INTO book_order_items (order_id, book_id, title, slug, price_aed)
  SELECT v_order_id, id, published_title, published_slug, published_price_aed
    FROM book_items WHERE id = ANY(v_ids);

  UPDATE book_items
     SET status = 'held', held_until = v_expires, held_order_id = v_order_id
   WHERE id = ANY(v_ids);

  RETURN jsonb_build_object(
    'ok', true, 'order_id', v_order_id, 'order_no', v_order_no,
    'hold_expires_at', v_expires, 'subtotal', v_subtotal, 'item_count', v_count
  );
END;
$$;

-- Supabase grants EXECUTE on new functions to anon/authenticated by
-- default. These must only run through our server (service role).
REVOKE ALL ON FUNCTION release_expired_book_holds() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION create_book_order(uuid[], text, text, text, text, text, text, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION release_expired_book_holds() TO service_role;
GRANT EXECUTE ON FUNCTION create_book_order(uuid[], text, text, text, text, text, text, text, integer) TO service_role;
