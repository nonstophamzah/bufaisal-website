-- =====================================================================
-- 025 — whatsapp_click_sources: first-touch source per WhatsApp click
-- =====================================================================
--
-- One row per Negotiate / WhatsApp click on the public site, carrying the
-- visitor's FIRST-touch source (see src/lib/attribution.ts):
--
--   ref_code      short code also appended to the WhatsApp pre-fill as
--                 "Ref: <CODE>" (FB-AD, GG-AD, GG, AI, DIRECT, …)
--   utm_*         raw UTM tags (or referrer host in utm_source) at first touch
--   landing_path  first page the visitor landed on
--
-- Written only by /api/track-click with the service-role client. RLS is
-- enabled with NO policies, so anon/authenticated can neither read nor write.
-- The route treats this insert as best-effort: until this migration is run,
-- clicks keep counting exactly as before and the insert silently no-ops.
-- =====================================================================

CREATE TABLE IF NOT EXISTS whatsapp_click_sources (
  id              BIGSERIAL PRIMARY KEY,
  item_id         UUID NOT NULL,
  ref_code        TEXT NOT NULL,
  utm_source      TEXT,
  utm_medium      TEXT,
  utm_campaign    TEXT,
  utm_content     TEXT,
  landing_path    TEXT,
  first_touch_at  TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE whatsapp_click_sources
  DROP CONSTRAINT IF EXISTS whatsapp_click_sources_ref_code_check;

ALTER TABLE whatsapp_click_sources
  ADD CONSTRAINT whatsapp_click_sources_ref_code_check
  CHECK (ref_code IN ('FB-AD','IG-AD','GG-AD','FB','IG','GG','SEARCH','AI','TT','AD','REF','WA','DIRECT'));

CREATE INDEX IF NOT EXISTS whatsapp_click_sources_created_at_idx
  ON whatsapp_click_sources (created_at DESC);

CREATE INDEX IF NOT EXISTS whatsapp_click_sources_ref_code_idx
  ON whatsapp_click_sources (ref_code, created_at DESC);

ALTER TABLE whatsapp_click_sources ENABLE ROW LEVEL SECURITY;
