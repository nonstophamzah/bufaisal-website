-- =====================================================================
-- 026 — Books: separate storage for bufaisal.ae/books
-- =====================================================================
--
-- Books get their OWN tables. Nothing in shop_items, audit_log, or any
-- furniture/appliance table is touched by this migration.
--
-- Why separate (decided 2026-12-10, Hamzah):
--   * The homepage fetches the whole visible shop_items catalog; PostgREST
--     caps at 1000 rows. Thousands of books in shop_items would silently
--     push furniture off the homepage.
--   * Books need an ISBN lookup step and their own AI prompt, not the
--     furniture SEO Agent v1.0 pipeline.
--
-- Same STRUCTURE as furniture (locked):
--   worker upload  -> status='processing'
--   ISBN lookup + AI in background -> status='pending'
--   admin approves ONE AT A TIME (no "approve all" yet) -> status='published'
--   sold / archived
--
-- Column prefixes mirror shop_items' schema separation:
--   worker_*    what the staff member entered on the phone (never overwritten)
--   lookup_*    raw book data from the ISBN lookup (Google Books / Open Library)
--   ai_*        AI-generated listing content
--   admin_*     admin overrides at approval time
--   published_* snapshot the public site reads (admin_* ?? ai_* ?? lookup_*)
--
-- One row = one PHYSICAL copy. Two copies of the same ISBN = two rows,
-- each with its own condition, price and photos, so a copy can never be
-- sold twice.
--
-- RLS: anon can read published, unsold rows only. All writes go through
-- server API routes with the service-role key.
-- =====================================================================

CREATE TABLE IF NOT EXISTS book_items (
  id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at                  timestamptz NOT NULL DEFAULT now(),
  updated_at                  timestamptz NOT NULL DEFAULT now(),

  status                      text NOT NULL DEFAULT 'processing',

  -- ---- worker (phone upload) ---------------------------------------
  worker_id                   text NOT NULL,
  worker_shop_id              text NOT NULL,
  worker_isbn                 text,            -- null when the book has no barcode
  worker_condition_grade      text NOT NULL,
  worker_price_aed            integer NOT NULL,
  worker_note                 text,
  worker_photo_front_url      text NOT NULL,   -- front cover of THIS copy
  worker_photo_back_url       text NOT NULL,   -- back cover (shows ISBN barcode)
  worker_photo_3_url          text,            -- optional: spine / damage / inside

  -- ---- ISBN lookup -------------------------------------------------
  lookup_source               text,            -- 'google_books' | 'open_library' | 'none'
  lookup_isbn_10              text,
  lookup_isbn_13              text,
  lookup_title                text,
  lookup_subtitle             text,
  lookup_authors              text[],
  lookup_publisher            text,
  lookup_published_date       text,            -- free text: '2018', '2018-10-16'
  lookup_page_count           integer,
  lookup_language             text,            -- ISO code, e.g. 'en', 'ar'
  lookup_description          text,
  lookup_categories           text[],
  lookup_cover_url            text,            -- copied into Cloudinary, never hotlinked
  lookup_raw                  jsonb,

  -- ---- AI ----------------------------------------------------------
  ai_title                    text,
  ai_subtitle                 text,
  ai_author                   text,
  ai_category                 text,
  ai_format                   text,            -- 'Paperback' | 'Hardcover' | ...
  ai_language                 text,
  ai_series_name              text,
  ai_series_number            integer,
  ai_reading_age              text,
  ai_summary                  text,            -- original wording, NOT the publisher blurb
  ai_seo_title                text,
  ai_meta_description         text,
  ai_slug                     text,
  ai_product_schema           jsonb,
  ai_faqs                     jsonb,
  ai_confidence               numeric(3,2),
  ai_flags                    text[],
  ai_model                    text,
  ai_completed_at             timestamptz,

  -- ---- admin overrides ---------------------------------------------
  admin_title                 text,
  admin_author                text,
  admin_category              text,
  admin_summary               text,
  admin_price_aed             integer,
  admin_condition_grade       text,
  admin_approved_by           text,
  admin_approved_at           timestamptz,

  -- ---- published snapshot (what the public site reads) -------------
  published_title             text,
  published_subtitle          text,
  published_author            text,
  published_category          text,
  published_format            text,
  published_language          text,
  published_publisher         text,
  published_published_date    text,
  published_page_count        integer,
  published_isbn_13           text,
  published_isbn_10           text,
  published_series_name       text,
  published_series_number     integer,
  published_reading_age       text,
  published_summary           text,
  published_seo_title         text,
  published_meta_description  text,
  published_slug              text,
  published_cover_url         text,
  published_product_schema    jsonb,
  published_faqs              jsonb,
  published_price_aed         integer,
  published_condition_grade   text,
  published_at                timestamptz,

  -- ---- sale --------------------------------------------------------
  sold_at                     timestamptz,
  sold_by                     text,
  sold_channel                text,

  CONSTRAINT book_items_status_check
    CHECK (status IN ('processing', 'pending', 'published', 'sold', 'archived')),
  CONSTRAINT book_items_shop_check
    CHECK (worker_shop_id ~ '^BF[1-5]$'),
  CONSTRAINT book_items_worker_grade_check
    CHECK (worker_condition_grade IN ('Excellent', 'Good', 'Fair')),
  CONSTRAINT book_items_admin_grade_check
    CHECK (admin_condition_grade IS NULL OR admin_condition_grade IN ('Excellent', 'Good', 'Fair')),
  CONSTRAINT book_items_worker_price_check
    CHECK (worker_price_aed > 0),
  CONSTRAINT book_items_admin_price_check
    CHECK (admin_price_aed IS NULL OR admin_price_aed > 0),
  CONSTRAINT book_items_sold_channel_check
    CHECK (sold_channel IS NULL OR sold_channel IN ('online', 'shop'))
);

-- Public book URLs are /books/<slug>; unique among rows that have one.
CREATE UNIQUE INDEX IF NOT EXISTS book_items_published_slug_key
  ON book_items (published_slug)
  WHERE published_slug IS NOT NULL;

CREATE INDEX IF NOT EXISTS book_items_status_idx
  ON book_items (status, created_at DESC);

CREATE INDEX IF NOT EXISTS book_items_public_feed_idx
  ON book_items (published_category, published_at DESC)
  WHERE status = 'published';

-- Same ISBN scanned again -> reuse lookup, add another copy.
CREATE INDEX IF NOT EXISTS book_items_isbn_idx
  ON book_items (worker_isbn)
  WHERE worker_isbn IS NOT NULL;

-- Keep updated_at honest.
CREATE OR REPLACE FUNCTION book_items_set_updated_at()
RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS book_items_updated_at ON book_items;
CREATE TRIGGER book_items_updated_at
  BEFORE UPDATE ON book_items
  FOR EACH ROW EXECUTE FUNCTION book_items_set_updated_at();

ALTER TABLE book_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon reads published books" ON book_items;
CREATE POLICY "anon reads published books"
  ON book_items
  FOR SELECT
  TO anon, authenticated
  USING (status = 'published');

-- No INSERT/UPDATE/DELETE policies: writes are service-role only.

-- =====================================================================
-- book_audit_log — every transition, mirrors audit_log's shape.
-- (audit_log.item_id is an FK to shop_items, so books need their own.)
-- =====================================================================

CREATE TABLE IF NOT EXISTS book_audit_log (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id       uuid REFERENCES book_items(id) ON DELETE SET NULL,
  action        text NOT NULL,   -- 'submitted' | 'lookup_completed' | 'ai_completed' | 'admin_approved' | 'admin_rejected' | 'sold' | ...
  actor_type    text NOT NULL,   -- 'worker' | 'ai' | 'admin' | 'system'
  actor_id      text,
  before_state  jsonb,
  after_state   jsonb,
  metadata      jsonb,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS book_audit_log_book_idx
  ON book_audit_log (book_id, created_at DESC);

ALTER TABLE book_audit_log ENABLE ROW LEVEL SECURITY;
-- No policies: service-role only.
