-- 028: where each physical book copy is stored (shelf / box), so staff can
-- find it when an order comes in without searching every shelf.
-- Free text, entered by the uploader ("B3", "BOX 12"), editable in admin.
-- Safe to re-run.

ALTER TABLE book_items ADD COLUMN IF NOT EXISTS shelf_location text;

ALTER TABLE book_items DROP CONSTRAINT IF EXISTS book_items_shelf_location_len;
ALTER TABLE book_items ADD CONSTRAINT book_items_shelf_location_len
  CHECK (shelf_location IS NULL OR char_length(shelf_location) <= 30);

CREATE INDEX IF NOT EXISTS book_items_shelf_location_idx ON book_items (shelf_location);
