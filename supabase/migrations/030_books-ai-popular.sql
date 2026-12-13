-- 030: AI "widely known" popularity check (2026-12-13). ADDITIVE ONLY.
-- Popular = Open Library want-to-read >= threshold OR the AI says the title
-- is widely known (bestseller, classic, viral/BookTok, well-known
-- business/self-help). The AI verdict is cached per ISBN so each title is
-- judged once. Safe to re-run.

ALTER TABLE book_items ADD COLUMN IF NOT EXISTS ai_popular        boolean;
ALTER TABLE book_items ADD COLUMN IF NOT EXISTS ai_popular_reason text;

ALTER TABLE book_isbn_cache ADD COLUMN IF NOT EXISTS ai_widely_known        boolean;
ALTER TABLE book_isbn_cache ADD COLUMN IF NOT EXISTS ai_widely_known_reason text;
ALTER TABLE book_isbn_cache ADD COLUMN IF NOT EXISTS ai_checked_at          timestamptz;

-- Lower the Open Library threshold to 100 (Hamzah's spec; still editable in
-- admin → Settings & test). Only touches the threshold key.
UPDATE book_settings
SET value = jsonb_set(value, '{min_want_to_read}', '100'::jsonb), updated_at = now(), updated_by = 'migration 030'
WHERE key = 'popular';
