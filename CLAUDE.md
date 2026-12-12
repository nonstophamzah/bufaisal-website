# Bu Faisal — Project Context for Claude

## What This Project Is

Bu Faisal is a Next.js 14.2 platform for a UAE-based second-hand goods business operating 5 shops (A–E) in Ajman. It has two major systems:

1. **Marketplace (bufaisal.ae)** — Customer-facing ecommerce where people browse items and WhatsApp to buy
2. **Appliance Tracker (/appliances)** — Internal operations system tracking appliance intake, repair, movement, and delivery across shops and the Jurf repair warehouse

The long-term goal: make the appliance tracking system so precise that an AI agent can run the operational workflow autonomously — employees upload 1–2 photos with minimal context, and the system handles identification, categorization, routing, status updates, and notifications.

## Tech Stack

- **Framework:** Next.js 14.2 (App Router), React 18, TypeScript
- **Styling:** TailwindCSS 3.4, custom `font-heading` class for headings
- **Database:** Supabase (PostgreSQL with RLS policies)
- **Auth:** PIN-based admin login (bcrypt), shop passwords (bcrypt), entry/manager codes for appliance tracker
- **AI:** Anthropic Claude. Two models in production:
  - `claude-haiku-4-5-20251001` for the legacy `/api/gemini` actions (appliance tracker barcode scan, diesel route OCR). Migrated from Gemini in PR #11; route file still named for legacy reasons.
  - `claude-sonnet-4-6` for the Phase 4 listing-generator pipeline at `/api/items/[id]/generate-listing`. The locked SEO Agent v1.0 prompt at `lib/prompts/listing-generator-v1.md` is the system prompt.
- **Images:** Cloudinary (uploads), Supabase Storage, Unsplash (category cards). next/image is wired to a custom loader at `src/lib/cloudinary-loader.ts` that injects Cloudinary transforms (`f_auto,q_<n>,w_<n>,c_limit`) and bypasses Vercel's `/_next/image` optimizer entirely (which 402'd at the Hobby quota on 2026-05-09 and broke every Cloudinary thumbnail site-wide — see PR #27).
- **Hosting:** Vercel
- **Analytics:** Facebook Pixel, Google Analytics, Microsoft Clarity (session recording, public routes only — see the Clarity convention below before touching it or the CSP).

## Architecture

```
src/
├── app/                    # Next.js App Router pages
│   ├── page.tsx            # Marketplace homepage (category pills, product grid)
│   ├── item/[id]/          # Product detail pages (SSR metadata)
│   ├── team/               # Worker upload portal. Phase 3 rebuilt this around the locked pill design: 4 photos (3 item + 1 visually-distinct barcode) → Used/New → Excellent/Good/Fair (when Used) → Negotiable Yes/No → price → optional note. NO AI button. Submit lands the row in status='processing' and Phase 4 runs the AI in the background.
│   ├── admin/              # Legacy admin dashboard (settings, analytics, Live/Sold/Hidden tabs). Phase 5 added a "→ New Pending [BETA]" link in the nav. The legacy Pending tab was REMOVED on 2026-05-10 after two production rows were approved through it and ended up status='published' with all 12 published_* columns NULL — the legacy approve flow at /api/admin/items never computed them. All approvals now go through /admin/pending. Default tab is 'published' (Live). The 'pending' value stays in the Tab union and the API for backwards compat with any direct callers (none in current code) until Phase 9.
│   ├── admin/pending/      # Phase 5: NEW admin pending dashboard. /admin/pending lists rows with status='pending' (strict). /admin/pending/[id] is the full-page detail editor with photo lightbox, 17 editable fields, audit_log history, sticky action bar (Approve/Save/Regenerate/Reject). Quick Approve gated by confidence ≥ 0.8 AND no flags AND no admin overrides — server re-checks the same rule.
│   ├── appliances/         # Appliance tracker (the core ops system)
│   │   ├── page.tsx        # Entry code gate
│   │   ├── select/         # Worker selection (SHOP/JURF/SECURITY tabs)
│   │   ├── shop/in/        # 3-screen intake: details → photo → confirm
│   │   ├── shop/out/       # Track outflows
│   │   ├── jurf/           # Jurf warehouse team workflow
│   │   ├── cleaning/       # Cleaning team
│   │   ├── security/       # Security logging
│   │   ├── delivery/       # Delivery tracking
│   │   ├── manager-gate/   # Manager code entry
│   │   └── manager/        # Manager dashboard (search, bulk actions, CSV export)
│   └── api/
│       ├── auth/           # Admin PIN validation (bcrypt, rate-limited)
│       ├── shop-auth/      # Shop password validation (bcrypt)
│       ├── appliances/     # All appliance CRUD (single POST endpoint, action-based)
│       ├── gemini/         # Claude Haiku image analysis (legacy name; serves appliance tracker + diesel)
│       ├── team/items/     # Worker submit endpoint (Phase 3). Inserts row with status='processing' and fires waitUntil() to /api/items/[id]/generate-listing.
│       ├── items/[id]/generate-listing/  # Phase 4: background AI processor. Bearer auth via INTERNAL_API_SECRET. Loads the locked SEO Agent v1.0 prompt, calls Sonnet, populates 24 ai_* columns, flips status='processing' → 'pending'.
│       ├── cron/cleanup-stuck-processing/ # Phase 4 safety net. Daily cron (Hobby tier cap) plus piggyback on every worker submit — flips any 'processing' row older than 10 min to 'pending' with ai_stuck_in_processing flag.
│       ├── jobs/generate-listing/ # LEGACY. Filters strictly on status='agent_drafting' (no rows match anymore). Has zero callers in current code. Retires in Phase 9.
│       ├── admin/items/    # Legacy admin actions endpoint (approve / reject / hide / mark-sold / etc., action-dispatched POST). Untouched by Phase 5.
│       ├── admin/pending/  # Phase 5: sidecar admin endpoints for the new dashboard. GET / (list), GET|PATCH /[id] (detail + save admin_* edits), POST /[id]/approve (full publish + legacy mirror), POST /[id]/quick-approve (server re-checks the strict gate, returns 422 if not eligible), POST /[id]/reject (status='archived'), POST /[id]/regenerate (waitUntil → /api/items/[id]/generate-listing with force=true). All write to audit_log with actor_type='admin'.
│       └── track-click/    # WhatsApp click tracking
├── scripts/
│   └── process-backlog.ts  # One-time runner: drains any status='processing' rows by curling the generate-listing endpoint. Safe to re-run; supports --force for 'pending' reprocessing.
├── components/             # Shared UI (Navbar, Hero, ItemCard, Footer, WhatsAppFloat)
└── lib/
    ├── supabase.ts         # Anon client + TypeScript interfaces (ShopItem.status union: processing | pending | published | agent_drafting | sent_back | null)
    ├── supabase-admin.ts   # Service role client (server-side only)
    ├── ai.ts               # CLAUDE_MODEL (Haiku constant) + CLAUDE_SONNET_MODEL constant. Plus the legacy buildItemListingPrompt + callAIVision used by /api/gemini.
    ├── cleanup-stuck.ts    # rescueStuckItems(): shared cleanup logic used by the cron route AND the piggyback waitUntil() on every worker submit.
    ├── admin-pending-api.ts        # Phase 5: typed client wrappers for the /api/admin/pending sidecar endpoints. Bearer from sessionStorage, 401 → bounce to /admin.
    ├── admin-pending-publish.ts    # Phase 5: server-only helpers — buildPublishUpdate() (computes published_* exclusively; the legacy mirror block retired in Phase 6.6 / PR #50) and writeAdminAudit().
    ├── resolve-public-item-fields.ts  # Phase 6.3 resolver: the seven text fields the public site reads off shop_items. Pattern `published_X ?? legacy_X` (?? not ||). Phase 6.4 PR A extended it with the five JSONB fields (productSchema, faqSchema, specTable, faqs, trustSignals). Still load-bearing for pre-Phase-5 legacy rows; retires only after the legacy text columns are physically dropped from shop_items (Phase 9 or later).
    ├── resolve-schema-images.ts    # Phase 6.4 prerequisite (PR #41): substituteSchemaImages() — substitutes placeholder `image[]` tokens in stored published_product_schema with real Cloudinary URLs at publish time. Called by admin-pending-publish.ts and the one-shot backfill script. Pure function, returns a clone.
    ├── augment-product-schema.ts   # Phase 6.4 PR A: augmentProductSchema() — render-time SEO augmentation of stored published_product_schema with page-level fields the AI cannot know (sku, canonical url, category, seller block with legalName, "Price is negotiable." description hint when applicable). Non-destructive — only fills gaps, never overwrites existing keys. Pure function. Called by src/app/item/[id]/page.tsx.
    ├── similar-items.ts    # Phase 6.4 PR B: fetchSimilarItems() — three-tier query for related products. Tier 1 = same brand + same category, Tier 2 = same category + same worker_shop_id, Tier 3 = same category overall. Within each tier orders by published_at DESC (freshness). Dedupes across tiers by id, slices to 8. Returns [] if total < 4 (MIN_THRESHOLD) so the section hides. Filters on published_brand/published_category for Phase 6.5 forward-compat. Anon Supabase client, RLS reads published items only.
    ├── shops.ts            # Phase 6.4 PR B: canonical shop config for the public site. SHOPS record maps BF1–BF5 to display names + Google Maps GBP URLs for all 5 Ajman shops. getShop(workerShopId) lookup. Imported by /item/[id], ItemCard, and buildWhatsAppUrl (canonical shop name for WhatsApp drafts) after Phase 6.5b.1; NOT by /admin (legacy shop_source/shop_label reads in admin still work). The thin SHOPS in constants.ts remains unchanged and should retire in a future cleanup PR.
    ├── local-business-schema.ts    # Phase 7 PR #53: LOCAL_BUSINESS_SCHEMAS — static array of 5 sibling LocalBusiness JSON-LD entities (one per shop) with per-shop geo + aggregateRating + sameAs GBP URLs, all cross-referenced to root Organization via parentOrganization. Imported by both /page.tsx and /shop/page.tsx; emitted as 5 sibling <script> tags. Shared fields (telephone, openingHours='Mo-Su 09:00-23:00', priceRange='AED 50 - AED 5000', image, parentOrg) live in two SHARED constants at the top of the file.
    ├── item-image.ts       # Image hotfix (PR #27): centralized fallback chain for the public site. getItemImageUrl() (with /og-image.png placeholder, for <img>) and resolveItemImageUrl() (without, for JSON-LD). Chain: thumbnail_url > image_urls[0] > worker_photo_brand_url > placeholder. Also exports getAllItemPhotos() used by resolve-schema-images.ts.
    ├── cloudinary-loader.ts        # Image hotfix (PR #27): custom next/image loader. For res.cloudinary.com URLs injects f_auto,q_<n>,w_<n>,c_limit; other URLs pass through. Wired via next.config.mjs `images.loader = 'custom'` so /_next/image is no longer in the path.
    ├── appliance-api.ts    # Client-side API wrapper for /api/appliances
    ├── appliance-catalog.ts # 12 product types, 90+ brands, legacy mapping
    ├── constants.ts        # 8 categories, shop list (thin — see shops.ts for canonical public-site shop config), WhatsApp URL builder
    ├── rate-limit.ts       # In-memory rate limiter
    ├── verify-origin.ts    # Origin/referer validation
    ├── fbpixel.ts          # Facebook Pixel
    └── lang.tsx            # EN/AR language context

lib/                        # ROOT-level (NOT src/lib). Phase 4 added this for files that need to live outside the Next.js src/ tree but still be bundled into serverless functions via outputFileTracingIncludes.
└── prompts/
    └── listing-generator-v1.md  # The locked SEO Agent v1.0 prompt. Loaded at runtime by /api/items/[id]/generate-listing via fs.readFileSync.
```

## Database Schema (Supabase)

### Core Tables

**shop_items** — Marketplace products
- Key fields: barcode, item_name, brand, product_type, category, sale_price, shop_source, image_urls[], is_published, is_sold, is_hidden, is_featured, condition, seo_title, seo_description, listing_type ('used'|'new'|null), negotiable, status ('processing'|'pending'|'published'|'agent_drafting'|'sent_back'|null)
- 67 schema-separation columns added in Phase 1 with prefixes `worker_*`, `ai_*`, `admin_*`, `published_*` — see `docs/Bufaisal-Claude-Code-Implementation-Spec-v1_0_1.md` Phase 1B for full list.
- RLS: anon can read published items; service_role for writes

**appliance_items** — Appliance operations (THE CRITICAL TABLE)
- Key fields: barcode, product_type, brand, status, condition (working/not_working/scrap/pending_scrap/repaired), location_status (at_shop/sent_to_jurf/at_jurf/in_repair/repaired/sent_to_shop/delivered/denied), problems[], shop (A–E), photo_url, date_received, date_sent_to_jurf, tested_by, repair_notes, repair_cost, destination_shop, created_by, approval_status (pending/approved/rejected)
- Cleaning fields (added April 2026): cleaning_status (pending/in_cleaning/cleaned/legacy_skipped), cleaned_by, date_cleaning_claimed, date_cleaned, before_cleaning_photos[4 — inside/outside/front/back], after_cleaning_photos[4 — same angles], cleaning_flagged, cleaning_flag_note, cleaning_flagged_at
- RLS: service_role only

**appliance_workers** — Team roster (13 workers across SHOP/JURF/SECURITY/MANAGER tabs)
**appliance_config** — entry_code, manager_code
**shop_passwords** — Bcrypt hashed passwords per shop
**website_config** — CMS settings (hero text, WhatsApp number, etc.)
**duty_managers** — Active managers per shop
**appliance_audit_log** — Action tracking (user_name, action, item_id, details JSONB)
**audit_log** — Cross-system action tracking added in Phase 1 of the listing-generator rebuild. RLS-locked, service_role only. Phase 4 writes `ai_completed` rows; the daily cleanup cron and piggyback rescue write `cleanup_stuck_processing` rows. Phase 5's new admin pending dashboard writes `admin_approved` (with `via=detail_editor` or `via=quick_approve` and `overrides_applied`), `admin_edited`, `admin_rejected`, `admin_regenerate_triggered`. Legacy `/admin` (action='approve' on /api/admin/items) still does NOT write here — that path retires in Phase 9 once the new dashboard handles all flows.

## Listing Generator Pipeline (Phases 1–7 complete, verified May 2026)

The full pipeline turning a worker upload into a published listing on bufaisal.ae:

1. **Worker submit** (`/team` → `POST /api/team/items`) — inserts row with `status='processing'`. Fires two `waitUntil()` side effects: (a) the AI processor for THIS row, (b) `rescueStuckItems()` to clean any other stuck rows piggybacked on this submit.
2. **Phase 4 AI processor** (`POST /api/items/[id]/generate-listing`, Bearer-auth'd via `INTERNAL_API_SECRET`) — fetches the row, calls Sonnet 4.6 with the locked SEO Agent v1.0 prompt + 4 photo URLs, validates the JSON output (max 3 attempts), populates 24 `ai_*` columns, flips `status='processing'` → `'pending'`. Every failure mode (`ai_api_timeout`, `ai_json_invalid`, `ai_validation_failed`, `photo_missing`, `ai_auth_error`) still produces a `'pending'` row with the appropriate flag — items NEVER stay in `'processing'`.
3. **Cleanup safety net** — daily cron at 4am UTC + piggyback on every worker submit. Flips any `'processing'` row older than 10 min to `'pending'` with the `ai_stuck_in_processing` flag.
4. **Admin approve** (Phase 5) — primary path is `/admin/pending` → `POST /api/admin/pending/[id]/approve` (full editor) or `/quick-approve` (one-tap, server-gated on confidence ≥ 0.8 + no flags + no admin overrides). Computes `published_*` columns (`admin_*` override ?? `ai_*`), writes `published_at` + `admin_approved_*`, status → `'published'`, `is_published=true`. The legacy mirror block in `admin-pending-publish.ts` was retired in **Phase 6.6 (PR #50)** after Phases 6.5b.1 (PR #47) and 6.5b.2 (PR #49) cut every public surface over to `published_*` / canonical sources — admin approvals now write `published_*` columns exclusively. Audit log row written on every transition. Legacy `/admin` Pending tab REMOVED in PR #28 (Option B) — all approvals now route through `/admin/pending`; the legacy `/api/admin/items` action='approve' endpoint stays for direct-API-callers compatibility but has no UI surface.

5. **Public render** (Phases 6.3 + 6.4 + 6.5b) — every public surface reads `published_*` / canonical sources exclusively. `/item/[id]` renders from `published_*` columns via `resolvePublicItemFields()` (text fields, PR #40) and direct reads (JSONB fields, PR #44). `/`, `/shop`, `/categories`, `ItemCard`, `/api/feed`, and `buildWhatsAppUrl` migrated to canonical sources in 6.5b.1 (PR #47, row-based display) and 6.5b.2 (PR #49, SSR query filters). Layout sections in source order: photo gallery (main image + thumbnail strip, `worker_photo_*` chain via `item-image.ts`) → details column (category pill, condition badge, h1, brand, price + Negotiable chip, trust signals from `published_trust_signals`, description from `published_description`, optional condition notes, specifications `<table>` from `published_spec_table` with canonical key order, Photos accordion-style grid with click-to-lightbox via `yet-another-react-lightbox`, FAQ accordion from `published_faqs` as native `<details>`, optional legacy 2×2 grid when `published_spec_table` is null, desktop Negotiate CTA) → full-width Similar items grid below the 2-column section when `fetchSimilarItems()` returns ≥4 matches. Two `<script type="application/ld+json">` blocks injected in the page header: augmented `published_product_schema` (sku, canonical url, category, seller with legalName, idempotent "Price is negotiable." description hint) + verbatim `published_faq_schema`. BreadcrumbList JSON-LD also rendered. Mobile sticky Negotiate bar + floating WhatsApp circle (generic site-wide contact CTA, NOT product-specific) are page-level fixed elements.

**End-to-end verified in production 2026-05-10:** Hitachi Top-Mount Refrigerator (`4cea5546-1da6-48cb-b6c2-bf7a61232278`) approved through `/admin/pending` at 18:12:33 UTC. SQL confirmed all `published_*` columns populated correctly: `published_seo_title`, `published_description` (296 chars), `published_spec_table`, `published_faqs`, `published_trust_signals`, `published_brand`, `published_category`, `admin_approved_at`, `admin_approved_by="Admin"`. Pipeline `processing → pending → published` works end-to-end. See `docs/PHASE_STATE.md` for the full record.

**The /api/admin/pending GET route has six cache-defeat layers** (PR #34) after a 6-hour debug session uncovered that `dynamic='force-dynamic'` does NOT in practice imply `fetchCache='force-no-store'` and `revalidate=0` for routes whose internal supabase-js fetch calls go through Next's data cache. All six layers must stay: (1) `dynamic='force-dynamic'`, (2) `revalidate=0`, (3) `fetchCache='force-no-store'`, (4) `unstable_noStore()` in handler, (5) fresh supabase client per-request, (6) custom fetch wrapper passing `cache:'no-store'`. Plus Cache-Control: no-store on the response (middleware + per-route belt-and-braces).

**Image rendering:** custom next/image loader at `src/lib/cloudinary-loader.ts` rewrites `res.cloudinary.com` URLs with Cloudinary's transforms (`f_auto,q_<n>,w_<n>,c_limit`) and bypasses `/_next/image` entirely. Required because Vercel Hobby's image-optimization quota 402'd on 2026-05-09, breaking every Cloudinary thumbnail site-wide (PR #27). Public-site fallback chain centralized in `src/lib/item-image.ts`: `thumbnail_url > image_urls[0] > worker_photo_brand_url > /og-image.png`.

## Appliance State Machine

### Condition States
- `working` — Item works, ready for sale
- `not_working` — Needs repair, may need Jurf
- `scrap` — Beyond repair
- `pending_scrap` — Marked for scrap, awaiting manager approval
- `repaired` — Fixed at Jurf, ready for delivery back

### Location States
- `at_shop` — Currently at originating shop
- `sent_to_jurf` — In transit to Jurf warehouse
- `at_jurf` — Received at Jurf
- `in_repair` — Claimed by a Jurf repair worker
- `repaired` — Repair complete, item held for cleaning gate
- `sent_to_shop` — Cleaning passed, in transit to destination shop
- `delivered` / `at_shop` (post-security-accept) — Delivered to destination shop
- `denied` — Security rejected at destination, sent to manager queue

### Cleaning Gate (added April 2026)
Between `repaired` and `sent_to_shop`, every item must pass through cleaning. Cleaners are workers with role=`cleaning` (they appear in the JURF tab of `/appliances/select` and route to `/appliances/cleaning`). Cleaning requires **4 before photos** and **4 after photos** — inside, outside, front, back. The Jurf SEND tab filters out any item whose `cleaning_status !== 'cleaned'`, so a repaired-but-not-yet-cleaned item cannot be shipped. Cleaners can also ALERT MANAGER (sets `cleaning_flagged=true` with a note) if they spot a defect during cleaning.

### Typical Flow
1. Shop worker logs item IN → condition assessed → `at_shop`
2. If not_working → manager approves → sent to Jurf → `sent_to_jurf`
3. Jurf repair worker claims → `in_repair` → repairs → `condition=repaired`, `location_status=repaired`, `cleaning_status=pending`
4. Cleaner claims → `cleaning_status=in_cleaning` → captures 4 before + 4 after photos → `cleaning_status=cleaned`
5. Jurf repair worker SENDs → `sent_to_shop`, destination set
6. Security at destination accepts → `at_shop` (delivered) or denies → `denied`

### Overdue Rule
Items with location_status `sent_to_jurf` for >24 hours are flagged as overdue in the manager dashboard.

## Sacred routes

These routes are never modified without explicit user permission, even for tangential cleanup. They are operationally load-bearing, owned by other phases, or have non-obvious invariants that aren't fully captured in code.

- `/team` — worker upload portal (Phase 3 locked pill design, mobile shop-floor flow)
- `/admin` — legacy admin dashboard (settings, analytics, Live/Sold/Hidden tabs)
- `/admin/pending` — Phase 5 admin pending dashboard
- `/appliances` (and nested `/appliances/*`) — internal appliance ops system. Rename to `/appliance-tracker` is locked per Decisions Log 2026-05-01 but parked on branch `v2-migration-foundation`, not yet on main.
- `/api/appliances` — internal API for the appliance tracker
- `/api/gemini` — Claude Haiku image analysis (legacy name; serves appliance tracker barcode scan + diesel route OCR)

If a task seems to require editing any of these, stop and ask first. "Stop and ask" includes type-safety knock-ons: even a `ShopItem` interface change that propagates into `/admin` is a touch that needs approval.

## Conventions

- **UI Pattern:** Mobile-first, tap-heavy interface. Big buttons, minimal typing. Workers use phones on the shop floor.
- **Color System:** Black/yellow brand colors. Green = working/success, Orange = not working/warning, Red = scrap/error, Blue = repaired/Jurf
- **Font:** `font-heading` class for all headings (uppercase, bold)
- **API Pattern:** Single POST endpoint per domain (`/api/appliances`) with `action` field to route operations. All server-side operations use `supabaseAdmin` (service role).
- **Auth Pattern:** No JWT/session cookies. PIN hashes in env vars (admin), bcrypt in DB (shop passwords), plain text codes (entry/manager — should migrate to bcrypt).
- **Image Handling:** `browser-image-compression` in a Web Worker, target ~400KB max, max 1600px on long edge, JPEG output, uploaded directly to Cloudinary (cloud `df8y0k626`, preset `bufaisal_unsigned`). Self-hosted library at `/browser-image-compression.js`. CSP includes `worker-src 'self' blob:`.
- **Cloudinary delivery sizing (locked 2026-09-20, Cloudinary was 137% over quota):** three rules, all verified by in-browser measurement — re-measure, never re-derive from the CSS by eye.
  - **`sizes` declares the RENDERED IMAGE width, not the grid column.** Every `next/image` candidate in the srcset is a separately generated, separately billed Cloudinary derivative, and the browser picks the smallest rung `>= sizes x DPR`. Bare viewport fractions (`50vw`, `25vw`) ignore container padding, grid gap, the `max-w-7xl` cap **and** `ItemCard`'s own 2px `border` — the feed card's grid column is 171px at a 390px viewport but the image inside it is **169px**. The old `50vw` declared 195px, three pixels past the 192px ceiling of the 384 rung at DPR 2, so every DPR-2 phone pulled **w_640 for a 169px slot**. That one overshoot made w_640 ~73% of all Cloudinary bandwidth while w_384 sat at 2.3%. Current values are exact column math: feed card `calc(50vw - 26px)` / `calc(33.4vw - 27px)` / `calc(25vw - 28px)` / `292px`. **Invariant: declared must never fall BELOW rendered at any viewport** (under-declaring selects too small a candidate and renders blurry) — measured margin is 0–8px, never negative.
  - **Breakpoints in `sizes` must match the Tailwind breakpoints of the actual grid.** The `/item/[id]` hero declared `(max-width: 768px)` while its two-column layout starts at `lg` (**1024px**), so between 769–1023px it rendered 852px wide against a 450px declaration — under-fetching the LCP image. The photos grid is nested *inside* the details column, so from `lg` up each tile is a quarter of a **half-width column** (140px at 1440px), not a quarter of the viewport; declaring `25vw` pulled w_750 for it, a 5.4x linear over-fetch.
  - **`imageSizes` / `deviceSizes` in [`next.config.mjs`](next.config.mjs) are capped: `[256, 384, 512]` and `[640, 750, 1080, 1200]`.** Next's defaults (up to 3840) were in force. Nothing on the site needs a >1200px delivery — the widest real slot is the item hero at 584px, and the lightbox asks for `w_1600` explicitly through the loader, which bypasses these arrays. **512 is load-bearing, not a round number:** a 169px card on a DPR-3 phone needs 507 device px, which without that rung rounds up to w_640 (44,164 B vs 32,300 B — 27% wasted). Adding a rung can only ever move a pick *down*, so it cannot regress a surface.
  - **Quality is `q_75` everywhere**, including the lightbox (was `q_90` at `w_1600`: 162,560 B -> 126,142 B, -22%). Verified visually indistinguishable at real rendered size on a DPR-2 display.
  - **Any Cloudinary URL that reaches a user-agent must carry a transform.** `/image/upload/` with no transformation segment serves the raw phone original (259 KB vs 18.6 KB at w_384). Three such sites were fixed: `og:image`/`twitter:image` on `/item/[id]` (re-fetched on every share unfurl), the Product JSON-LD `image[]`, and the `/shop` ItemList JSON-LD `image`. The Product `image[]` rewrite is a **render-time** step (`transformSchemaImages` in [`src/app/item/[id]/page.tsx`](src/app/item/[id]/page.tsx)) deliberately kept OUT of `augmentProductSchema()` — that helper is locked non-destructive and this overwrites a key; doing it at publish time in `resolve-schema-images.ts` would also touch the sacred admin path and leave every already-published row raw. `w_1200` is Google's recommended Product-image floor and `c_limit` never upscales.
  - **Still raw, deliberately untouched (inside sacred routes):** the `/admin` `PhotoLightbox` plain `<img>` ([AdminItems.tsx](src/app/admin/components/AdminItems.tsx)) and ~18 `photo_url` thumbnails across `/appliances` that render 40–64px boxes from full originals. `/diesel` (3) and `/carpenter-tracker` (6) are outside the sacred list but were also left alone. These are the remaining quota wins if the cap is still tight.
  - **Measuring gotchas:** (1) resizing the viewport after load does NOT re-pick — browsers never downgrade a responsive image, so every measurement needs a **fresh load per viewport**; (2) when the same photo appears in several elements (hero + thumb strip + photos grid), the later ones reuse the cached larger variant, so `currentSrc` is not a byte proxy there; (3) DPR-3 selection can be tested on a DPR-2 display at the viewport that produces the same `sizes x DPR` product — choice depends only on that product.
- **WhatsApp lead source attribution (added 2026-12-05):** [`src/lib/attribution.ts`](src/lib/attribution.ts) classifies a visitor's FIRST touch (UTM tags → `gclid`/`gbraid`/`wbraid` → `fbclid` → referrer) into a short `RefCode` (`FB-AD`, `IG-AD`, `GG-AD`, `FB`, `IG`, `GG`, `SEARCH`, `AI`, `TT`, `AD`, `REF`, `WA`, `DIRECT`) and stores it in the first-party cookie `bf_src` for 90 days. [`AttributionCapture`](src/components/AttributionCapture.tsx) (mounted in `layout.tsx`, public routes only, same prefix list as Clarity) writes it. **First touch wins**; only a weak stored code (`DIRECT`, `WA`) is upgraded. Our own WhatsApp loop (`wa.me`, `l.wl.co`, `respond.io`) is classified `WA` and never overwrites a real source — that loop is what inflates GA4 "Direct". `buildWhatsAppUrl(item, ref?)` appends a short opaque code to the item link as `?s=<code>` (`REF_SHORT` in `attribution.ts`, e.g. `FB-AD`→`fa`, `DIRECT`→`dr`) when `ref` is passed — **never a visible `Ref:` line, customers read the draft** (changed 2026-12-05). Click handlers pass `getRefCode()`. respond.io workflow **"Lead Source Capture"** (trigger: Conversation Opened) matches `?s=<code>` with "Last Incoming Message contains" and writes the full RefCode to the contact field **Lead Source** (`lead_source`). Codes are all exactly 2 chars so none is a substring of another; **changing a code in `REF_SHORT` requires changing the matching respond.io branch.** SSR-rendered `href`s carry no ref (cookie unreadable server-side), so the `/item/[id]` sticky `<a>` swaps its `href` in `onClick`. `/api/track-click` also logs the touch to `whatsapp_click_sources` (migration **025**, RLS on, no policies, service-role insert, best-effort — a missing table never fails the click count). The live Meta website ads use `utm_source=facebook&utm_medium=paid&utm_campaign={{campaign.name}}&utm_content={{ad.name}}` — keep `utm_medium=paid` (not `paid_social`) so GA4 history doesn't split. **Not covered:** chats started straight from Click-to-WhatsApp ads (never touch the site) and the generic "Hey, I'm interested" links in Footer / WhatsAppFloat / contact page (server-rendered hardcoded hrefs). **No cookie-consent banner exists** — GA4 and the Pixel already set cookies without one; adding consent is a separate decision.
- **Error Handling:** ErrorFlash/SuccessFlash components for user feedback. Toast pattern in manager dashboard.
- **Microsoft Clarity is a two-stage loader — do not "simplify" it (locked 2026-08-17, commit `a2fbd86`):** [`src/components/MicrosoftClarity.tsx`](src/components/MicrosoftClarity.tsx) MUST render Clarity's **inline bootstrap stub**, never a bare `<Script src="https://www.clarity.ms/tag/<id>" />`. The tag at `/tag/<id>` is a 707-byte loader that does **not** define `window.clarity` — its first statement *calls* it (`a[c]("metadata", ...)` with `a=window, c="clarity"`) and it reads `a[c].q` / `.v` / `.t`. Without the stub it throws `TypeError: a[c] is not a function` on line 1 and Clarity silently never starts: no `window.clarity`, no `_clck`/`_clsk` cookies, nothing uploaded, **zero sessions in the dashboard with no visible error on the page**. Seeing two `script[src*=clarity]` tags in the DOM is CORRECT and is not a double-mount — the stub injects the tag, the tag injects the real library from `scripts.clarity.ms`. Exactly one Clarity script is authored by us (one `<MicrosoftClarity />` mount in `layout.tsx`, one `clarity.ms/tag` string in `src/`); the tag carries its own dup-guard. Route gating (the internal-route prefix list) and the hardcoded `xrxwld2ts1` fallback are deliberate — there is no `NEXT_PUBLIC_CLARITY_PROJECT_ID` in Vercel and none is needed.
- **Clarity CSP entries must stay wildcarded, never pinned (locked 2026-08-17, commit `a2fbd86`):** all three directives in [`next.config.mjs`](next.config.mjs) use `https://*.clarity.ms` — `script-src` (tag + `scripts.clarity.ms` library), `connect-src` (session upload), `img-src` (`c.clarity.ms/c.gif` ID-sync pixel). **The collect shard rotates:** `n.clarity.ms`, `t.clarity.ms` and `a.clarity.ms` were all observed within a single debugging session. Pinning specific hosts will break ingest intermittently and look like a Clarity outage rather than a CSP bug. Derive any future host changes by reading the live tag source (`curl https://www.clarity.ms/tag/xrxwld2ts1`), not from documentation — the docs-sourced `c.bing.com` entry was wrong, appeared in neither the tag nor the 74 KB library, and was removed. Clarity failures are CSP-shaped and silent: the tag lands in the DOM and the console CSP error is the only signal, so a raw `curl` of the page HTML proves nothing (the script is `lazyOnload`, injected client-side). Verify in a real browser: `typeof window.clarity === 'function'`, `_clck`/`_clsk` cookies set, and a `*.clarity.ms/collect` request returning **204** (not 200 — 204 No Content is the success status for the ingest beacon).
- **Google tag CSP hosts are runtime-chosen, so never pin one collect host (locked 2026-11-07):** GA4 drops its hits on whichever `/g/collect` host `gtag.js` decides on at runtime, and Google reassigns that host server-side with no announcement and no client-side change. `connect-src` carried only `https://www.google-analytics.com`; on **2026-11-04** this property switched to `analytics.google.com` plus `www.google.com/g/collect?…&gaf=1`, so every hit was CSP-refused and **GA4 daily users fell from 500+ to ~5 with no deploy** — last commit on `main` was 2026-09-20. Current `connect-src` set: `*.google-analytics.com` (wildcarded for the regionN shards), `analytics.google.com`, `www.google.com`, `www.googletagmanager.com`; `img-src` uses `*.google-analytics.com` for the image-beacon fallback. **The failure is completely silent to a normal visitor** — `gtag.js` loads from googletagmanager (allowed by `script-src`), `window.gtag` is a function, `_ga` + `_ga_<ID>` cookies are set, and `gtag('event','page_view')` fires; only the outbound beacon dies. So `typeof window.gtag === 'function'` and the presence of `_ga` prove **nothing**. Diagnose with `performance.getEntriesByType('resource')` — if no entry contains a collect host, every hit is being dropped — and read the console for the `connect-src` violation. `report-to` / `report-uri` on the CSP would have caught this on 11-04 instead of three days later; worth adding. **Deliberately NOT allowlisted:** `*.g.doubleclick.net` (Google Signals — add it if Signals or Ads audiences are turned on; `stats.g.doubleclick.net` is currently attempted and blocked) and `*.google.<TLD>/ads/ga-audiences` (remarketing only, no effect on GA4 reporting, needs every country TLD enumerated). **Probable trigger:** Google's CSP guide notes the extended host set is "required for advertising features used by Google Ads-linked properties" — linking Google Ads or enabling Signals around 11-04 would flip the transport host with no repo change. The 11-04 → 11-07 gap is permanently lost; GA4 does not backfill.
- **The Meta Pixel needs `form-action` + `frame-src` for `www.facebook.com`, not just `img-src`/`connect-src` (locked 2026-11-07):** `fbevents.js` 2.9.x delivers events by POSTing a form into a hidden `facebook.com` iframe, so `form-action 'self'` alone refused **every** PageView even though `img-src` and `connect-src` already allowed `https://www.facebook.com`. Found while diagnosing the GA4 outage above; same silent shape — `fbq` is a function, `_fbp` is set, `fbq('track','PageView')` fires, and nothing leaves the page. **`fb_tr: []` in Resource Timing is not proof on its own** (Meta uses `sendBeacon` on some pages, which never appears there) — the proof is the console `form-action`/`frame-src` violations plus no `sendBeacon` call to facebook.com; confirm the fix in Meta Events Manager → Test Events, not in Resource Timing. Widening `form-action` is a real if narrow loosening: a script injection could POST to facebook.com. Keep it scoped to that single host — **never a wildcard** — and don't add other hosts to it. The per-session random endpoints Meta also attempts (`mpc-prod-*.run.app/events`, `e5-*.ecs.*.on.aws/events`) are **not** allowlistable (hostnames are generated per session) and PageView does not need them.
- **`PageViewTracker` is the ONLY source of pageviews, on both platforms (locked 2026-08-17, commits `a13631c` + `bb910f5`):** [`src/components/PageViewTracker.tsx`](src/components/PageViewTracker.tsx) fires both `fbq('track','PageView')` and `gtag('event','page_view')`. The GA4 config runs `send_page_view: false` and the Meta bootstrap in `layout.tsx` calls only `fbq('init')` — **do not re-add a script-level PageView to either.** They previously fired one each AND the tracker fired another, double-counting every real load on every route (2026-08-16: `/item/*` 2.42 views/user, `/categories` 3.15, against ~1.2 and ~1.6 real loads — the apparent "baseline" was itself doubled).
  - **Key on the semantic view, never on the `useSearchParams()` object.** Its identity changes on every navigation, so keying on it counted each infinite-scroll step as a pageview: `loadMore` does `router.replace('?page=N')` per step (`/` 10.49 views/user, `/shop` 13.07 vs ~2.4 on non-scrolling routes; Meta optimised delivery against ~4x real traffic). Deps are `pathname + category + q`. `page` (scroll depth) and `redirectedFrom` (display-only label whose dismiss also does a `router.replace`) are excluded, and `page` is kept out of the reported `page_search` too.
  - **Switching `loadMore` to `history.replaceState` does NOT avoid this.** Next intercepts it and syncs `useSearchParams()`, so the effect fires anyway — verified: a bare `replaceState` with no router involvement produced 1 gtag `page_view` + 1 fbq `PageView`.
  - **Dispatch on analytics-ready, not on effect-run.** Both bootstraps are `afterInteractive`, so neither global reliably exists when the effect runs, and both call sites are `if`-guarded — a missing global silently drops the event. On live `/item/[id]`: `domInteractive` 168ms but `fbevents.js` didn't start until 266ms, losing the Meta PageView on every item-page load. `whenReady()` polls for each global independently and cancels on unmount. GA4 only won that race by sitting earlier in `<head>`.
  - **Verifying:** count `fbq`/`gtag` **calls**, not network beacons. Meta uses `navigator.sendBeacon` on some pages, which never appears in Resource Timing — that reads as a false zero. Dev also double-counts via React StrictMode's effect double-invoke; verify against a production build.
- **Never set `scroll-behavior: smooth` on `html` (locked 2026-08-17, commit `c557ec1`):** it silently defeats back-navigation scroll restoration on every feed — the browser's restore scroll is animated rather than applied and gets lost. A/B on `/?page=3` (scroll to 9000 → open an item → Back): `smooth` → `scrollY 0`, `auto` → `scrollY 9000`, with identical document height and card count (18339px / 150 items) both times. This is what made back-nav feel broken; the cumulative `?page=N` refetch was reconstructing the feed correctly all along (resolves the item left unverified in the 2026-06-18 handoff). Scope smooth scrolling to the specific element, or pass `behavior: 'smooth'` to `scrollIntoView()`/`scrollTo()`, which ignores this CSS property.
- **`/shop` canonicals are built by WHITELISTING params (locked 2026-08-17, commit `6e84f35`):** `buildShopCanonical()` in [`src/app/shop/page.tsx`](src/app/shop/page.tsx) admits only `category` (when it resolves to a known slug) and `q`. Never add a param to the canonical by "stripping the bad ones" — a param added later would leak into the index by default. Current matrix: bare → `/shop`; known slug → **self**; known slug with **0** visible items → self + `noindex, follow`; legacy alias → the **resolved** slug (consolidates old/new URLs); unknown slug → `/shop` (it renders the unfiltered feed, so self-canonicalising it would open an unbounded duplicate space off one typo'd inbound link); `?q=` → **self** + `noindex, follow`; `?page=N` → the page-1 URL of that filter; `redirectedFrom` → stripped. `og:url` is derived from the same value — before this commit they disagreed, and every variant hardcoded `canonical: '/shop'`, telling Google all 11 category pages were duplicates of the unfiltered feed (contradicting locked Architecture decision **2.4**, "Filter URLs are SEO-indexable… canonical, indexable", and undermining PR #54's SSR ItemList, since signals on a page treated as a duplicate are attributed to the canonical target).
  - **Search pages must be SELF-canonical, never pointed at `/shop`.** Google warns that `noindex` plus a cross-URL canonical can propagate the noindex to the target; canonicalising `?q=` to `/shop` risks deindexing `/shop` itself. This is the one place the intuitive fix is the wrong one.
  - **The empty-category threshold is exactly 0, never a "thin" threshold.** Inventory turns over daily; a `<=2` rule would flap categories in and out of the index. Thin-but-real pages simply don't rank, which costs nothing. The count query **fails open** (returns 1 on error) — wrongly noindexing a stocked category is far worse than briefly indexing an empty one.
  - **`page` is dropped from the canonical** because page N is a cumulative superset of page 1, not distinct content, and it mutates the emitted ItemList (`numberOfItems` 50 at `page=1` vs 83 at `page=2` for the same category). Safe **only** because every item URL is in `sitemap.ts`, so crawl depth doesn't carry item discovery — re-check this if that ever stops being true.
  - **`sitemap.ts` lists only canonical indexable URLs.** The 11 category slugs are included with `lastModified` = freshest `published_at` in that category; aliases, 0-item categories, and every `?q=`/`?page=`/`?redirectedFrom=` URL are excluded. Sitemap inclusion must never land *before* the canonical fix — listing URLs that declare themselves duplicates reinforces the wrong signal.
  - **Not URL-addressable, so invisible to Google:** `sortBy` and `activeSubcategory` in `shop-client.tsx` are local `useState`. The subcategory tabs (Beds / Wardrobes / Nightstands…) generate no URL at all, so the multi-axis filter long-tail decision 2.4 actually describes (Type, Brand, Price, Condition, Shop) does not exist yet — `?category=` is one axis of five.
- **Feed queries select `FEED_COLUMNS`, never `select('*')` (locked 2026-08-17, commit `a0dbbc0`):** [`src/lib/feed-query.ts`](src/lib/feed-query.ts) defines the 27 columns the public feed reads, consumed by **all four** fetch sites so they can't drift — `getItems()` in `page.tsx` and `shop/page.tsx`, plus `buildQuery()` and the `subcatPool` fetch in `shop-client.tsx`. `select('*')` shipped all 67 columns including five JSONB schema blobs that only `/item/[id]` reads: ~16 KB of HTML per card, 849 KB on homepage page 1, 5.27 MB at page 7, ~22 MB for a full scroll. Now 303 KB / 1.65 MB (63–69% smaller). **Add new feed columns to the constant, not at the call site.** A missing column degrades to `undefined` at runtime and **TypeScript will not catch it** (rows are cast to `ShopItem`, whose fields are nullable) — the regression test is a byte-identical diff of rendered page-1 HTML (markup + JSON-LD + head) on `/`, `/shop`, and two category URLs.
  - **`ai_barcode_extracted` is load-bearing, not an `ai_*` leftover:** `buildWhatsAppUrl()` puts it in the 🔖 line of the Negotiate pre-fill. Dropping it silently removes the barcode from every WhatsApp message. It is the only `ai_*` column the feed needs. `condition_notes` is genuinely unused by the feed (grepped: `/item/[id]`, `/admin`, AI routes only).
  - **`asShopItems()` exists because supabase-js can only infer a row type from a `select()` it reads as a string literal;** a runtime-built column string types the result as `GenericStringError[]`. The cast is centralised there with its justification rather than repeated at five call sites.
  - **The row-cap guard is `console.error`, deliberately.** The homepage fetches the whole visible catalog every request and PostgREST caps at 1000 rows — past that the feed tail truncates **silently**, items vanishing from the site with no error. `checkFeedRowCap()` fires at ≥900 with the count and route. This is the trigger for **B2** (cursor pagination over a frozen rank window) — see the handoff for the full design; also trigger it if a lean page-7 payload exceeds ~1 MB or a category exceeds ~4 pages.
- **Public-side field resolution:** Public-facing renders of `shop_items` text MUST go through `resolvePublicItemFields()` at `src/lib/resolve-public-item-fields.ts`. Never read `item.item_name`, `item.description`, `item.seo_title`, `item.brand`, `item.category`, `item.product_type`, or `item.seo_description` directly in code that ends up in the browser, OG tags, JSON-LD, or any other user-agent-visible output. The helper handles the `published_X ?? legacy_X` fallback with `??` (nullish coalescing — NEVER `||`, an empty string on `published_*` is an intentional admin blank, not "missing"). The legacy text columns are no longer written on approval (Phase 6.6 retired the mirror); the resolver still serves any pre-Phase-5 rows via the fallback. Helper retires once the legacy columns are dropped from `shop_items` (Phase 9+).
- **Resolver-per-concern pattern (locked Phase 6.4):** Each public-side concern over `shop_items` lives in its own file in `src/lib/`. Current set: `resolve-public-item-fields.ts` (text fields), `resolve-schema-images.ts` (substitute placeholder `image[]` in stored schema at publish time), `augment-product-schema.ts` (page-level SEO augmentation at render time), `similar-items.ts` (tiered related-products query). New concerns get their own file rather than bloating an existing resolver. Pure functions wherever possible — no DB calls in render-time augmenters, no React in pure utilities.
- **Render-time SEO augmentation is non-destructive.** `augmentProductSchema()` only fills gaps in the stored schema — it never overwrites a key the AI or admin already emitted. Page-level fields the AI cannot know (canonical URL, sku, seller block) live in the augmenter. Storage stays clean; one source of truth for SEO output.
- **Negotiable source (locked Phase 6.4 PR A):** read `item.admin_negotiable ?? item.worker_negotiable` for public-site display + schema. The legacy `item.negotiable` column is no longer written by admin approval (Phase 6.6 retired the mirror) but stays populated at worker insert; do not introduce new readers against the legacy column.
- **Negotiate-everywhere CTA labeling (locked Phase 6.4 PR B):** every product-specific CTA on `/item/[id]` says **"Negotiate"** (Architecture doc 2.1). Desktop inline + mobile sticky buttons are product-specific and labeled NEGOTIATE. The floating green WhatsApp circle bottom-right is a generic site-wide contact CTA — stays as-is, NOT product-specific, not relabeled. `buildWhatsAppUrl()` already prefills the message with "want to negotiate" so the button label matches the prefilled tone.
- **Similar items cards are pure navigation.** Co-located `SimilarItemCard` in `src/app/item/[id]/item-detail-client.tsx` — single `<a href="/item/UUID">`, no per-card WhatsApp button. Reason: per-card WhatsApp on a "you might also like" grid opens chat about the wrong product (cognitive split with the page-level CTA) and creates 6–8 yellow CTA tiles of visual noise. The site-wide `ItemCard` in `src/components/` keeps its per-card WhatsApp button for homepage / shop feeds — those are conversion surfaces, similar-items grids are navigation surfaces.
- **Tiered similar-items query pattern (locked Phase 6.4 PR B):** `src/lib/similar-items.ts` runs Tier 1 (same brand + same category) → Tier 2 (same category + same shop) → Tier 3 (same category overall). Within each tier order by `published_at DESC` (freshness). Dedupe across tiers by id. Target = 8, MIN_THRESHOLD = 4 → return `[]` (hide section) when fewer than 4 matches. Filter columns are `published_brand` / `published_category` — the canonical sources after the Phase 6.5b SSR-filter cutover.
- **Shop feed is URL-driven (locked 2026-06-18):** `ShopClient` (`src/app/shop/shop-client.tsx`, shared by `/shop` and `/`) reads `activeCategory` and the pagination depth `?page=N` from the URL, not local state. SSR `getItems(category, q, page)` in both `shop/page.tsx` and `page.tsx` returns pages `1..N` in one shot via `.range(0, page * SHOP_PAGE_SIZE - 1)` (inclusive). This reconstructs the feed height on back-nav so native scroll restoration can land. `loadMore` is a `router.replace('?page='+next, { scroll: false })` (no history pollution); category/search use `router.push` (each filter change is a back-navigable history entry, and omitting `page` resets depth). A prop-sync effect (`setItems(initialItems)` on `initialItems` change) adopts each SSR payload; the only client-side fetch left is live as-you-type search (`fetchItems`, fires on a non-empty `search` term only — empty falls through to the SSR list). Don't reintroduce client-side pagination append or `setActiveCategory` — both were removed in this cutover.
- **Category sort-priority (locked 2026-06-21):** category feeds pin high-intent items to the top so shoppers don't have to scroll past low-intent ones (sofas were buried under TV stands, beds under wardrobes). Rules live in `src/lib/category-sort.ts` as an ordered `RegExp[]` per canonical `published_category` value — array index = tier (0 = highest); a name matching no rule is "everything else" and sorts last. Current prioritized categories: **Bedroom** (bed → wardrobe → mattress → nightstand/bedside), **Living Room** (sofa/sectional/couch/armchair → coffee table → tv stand/unit), **Dining & Kitchen** (dining table/set → dining chair → kitchen cabinet), **Office & Fitness** (desk → office chair → treadmill/exercise bike → filing cabinet). Appliances, Kids & Baby, Outdoor & Garden, Shoe Racks & Shelves have no rules and stay in recency order. Key invariants: (1) **word-boundary regexes** where a substring would misfire — `\bbed\b` so "Bedside Table" lands in the nightstand tier, not the bed tier; (2) matches the **resolved display name** (`resolvePublicItemFields().itemName`, i.e. `published_item_name ?? item_name`) so legacy rows sort correctly; (3) **stable sort** — within a tier the canonical `is_featured → created_at DESC → id DESC` order is preserved untouched (we deliberately did NOT switch the within-tier order to `published_at`); (4) **whole-category scope** — because Bedroom (130) and Living Room (60) exceed `SHOP_PAGE_SIZE` (50), `getItems` skips the DB `.range()` for a prioritized category, fetches the full category (≤ a few hundred rows), priority-sorts, then slices to the page window. This keeps the URL-driven pagination contract (pages `1..N`, `hasMore`) identical while ensuring an old-but-high-intent item (e.g. a bed beyond the 50 most-recent) still reaches page 1. Non-prioritized feeds keep the lighter DB-range pagination. Applied identically in both `src/app/page.tsx` and `src/app/shop/page.tsx` (shared `ShopClient`); a category that needs the full fetch is gated by `hasCategoryPriority()`.
- **Sparse-render hide thresholds:** Photo gallery section on `/item/[id]` hides if fewer than 2 valid `worker_photo_*` URLs. Similar items section hides if fewer than 4 matches. No empty-state placeholders, no "no similar items found" copy — silent suppression keeps the page tight.
- **Photo gallery uses `worker_photo_*` directly (canonical):** the Phase 6.4 PR B Photos grid sources `worker_photo_brand_url`, `worker_photo_2_url`, `worker_photo_3_url`, `worker_photo_barcode_url` in that order. NOT the legacy `image_urls > thumbnail_url > worker_photo_brand_url` chain — that fallback is for thumbnails / OG / single-image consumers via `item-image.ts`. The four canonical columns are positionally aligned with `published_image_alt_texts[i]`.
- **Spec-table canonical key order (locked Phase 6.4 PR A):** `Brand → Condition → Item Type → Capacity → Configuration → Color → Location → Delivery → then any remaining keys in insertion order`. Implemented by `orderSpecRows()` in `item-detail-client.tsx`. The "Location" row is rendered as a clickable Google Maps GBP link (via `getShop(worker_shop_id)`) when the shop has a `mapUrl`, plain text otherwise.
- **Seller block in Product JSON-LD includes legalName:** `{ '@type': 'Organization', name: 'Bufaisal', legalName: 'Bu Faisal General Trading LLC' }`. Trading name is customer-facing ("Bufaisal"), legal entity is machine-readable for SEO + Knowledge Panel + compliance (Decisions Log 2026-05-01 brand lock). Injected via `augmentProductSchema()`.
- **Alt-text fallback for photo gallery:** when `published_image_alt_texts[i]` is null, fall back to `"Product photo {i+1}"` — better screen-reader output than four identical product-name alts. (Distinct from the main hero `<Image alt>` rule below which uses the item name.)
- **Alt-text fallback:** Product `<Image alt>` and OG `image.alt` use `alt={f.itemName ?? 'Product image'}`. Never empty string — `alt=""` is the HTML convention for *decorative* images and tells assistive tech to skip them. Product photos are primary content.
- **JSON-LD script injection safety (locked Phase 6.4 PR A):** every `dangerouslySetInnerHTML` JSON-LD payload runs through an `escapeJsonLd()` helper that rewrites `</script>` to `<\/script>` (regex `/<\/(script)/gi → <\\/$1`) and then escapes remaining `<` to `<` as defense in depth. Prevents script-tag breakout from any user/AI-supplied schema content. Current consumer: `src/app/item/[id]/page.tsx`. Five other inline JSON-LD sites in the repo duplicate the simpler `replace(/</g, '\\u003c')` pattern — they predate this rule and should be migrated when next touched.
- **Lightbox library over hand-rolled for customer-facing image viewers:** `yet-another-react-lightbox@^3` (~30 KB gzipped) ships built-in focus trap, Escape key, keyboard arrow nav, body scroll lock, `aria-modal`. The repo's lean-dependency preference is correct for internal tools but accessibility-grade UX on commerce surfaces (where it's a legal-compliance and SEO concern) justifies the library. Internal-only modals (`PhotosModal` in `/appliances/manager/components/CleaningActivity.tsx`, the various admin dialogs) stay bespoke.
- **Sparse-inventory note for Phase 6+ public-facing sections:** layout patterns gated on "≥ N matching rows" (similar items, future related sections) will silently not render on production today — visible inventory is 3 rows. Verify rendering by temporarily lowering the threshold locally; never lower it in production code. Visual verification was done for PR #45 with threshold=2 → confirmed 2-card render correct → threshold restored to 4 before commit.
- **"Display" includes everything any user-agent reads:** When deciding whether something is in-scope for a `published_*` cutover, treat *display* as: visible text, meta tags (`<title>`, description, OG, Twitter), JSON-LD, `alt` attributes, ARIA labels, screen-reader output. *Non-display* is: server-side filter/search columns (`where category=…`, `ilike` searches), analytics payloads (FB Pixel `trackViewContent` / `trackWhatsAppClick`), IDs, FK references, internal logs.
- **Cutover-PR scope discipline:** Data-layer cutover PRs (legacy column → new column) must enumerate "in scope" and "out of scope" files in the PR body. Recurring out-of-scope buckets to call out by name: analytics calls (FB Pixel `trackViewContent` / `trackWhatsAppClick`), breadcrumb JSON-LD when explicitly locked inline, image-URL resolution when no `published_*` counterpart exists, and the legacy `/admin` UI (sacred — separate migration). The Phase 6.5b cutover (PRs #47, #49) and Phase 6.6 mirror deletion (PR #50) handled the public-site cuts for `ilike` search columns, `buildWhatsAppUrl` outbound message body, and `/api/feed`.

## Phase 6 cutover snapshot (complete 2026-05-12)

Phase 6.5 is COMPLETE. The public site reads `published_*` / canonical sources (`admin_*?? worker_*`, `ai_*`, `getShop()`) end-to-end. No public surface reads any legacy mirror column on `shop_items` anywhere. The legacy mirror block in `admin-pending-publish.ts` was deleted in Phase 6.6 (PR #50); admin approvals write `published_*` columns exclusively. Legacy text columns on `shop_items` are kept in the table for backward compatibility with pre-Phase-5 rows; column drop is scheduled for Phase 9 or later.

### ShopItem interface fields added during Phases 6.3 + 6.4 + 6.5b.1

All additive, nullable, no field renames. Per CLAUDE.md ripple rule the `ShopItem` interface ripples into `/admin` consumers — these additions caused zero behavior change because admin code reads existing legacy columns. Document for future sessions:

| Field | Type | Source | Added in |
|---|---|---|---|
| `worker_negotiable` | `boolean \| null` | Worker upload | PR #44 (formalized for resolver use) |
| `admin_negotiable` | `boolean \| null` | Admin override at approve time | PR #44 |
| `worker_shop_id` | `string \| null` (`'BF1'..'BF5'`) | Worker upload (token-derived) | PR #45 |
| `published_item_name` | `string \| null` | Publish snapshot | Phase 6.3 / PR #40 |
| `published_brand` | `string \| null` | Publish snapshot | Phase 6.3 / PR #40 |
| `published_category` | `string \| null` | Publish snapshot | Phase 6.3 / PR #40 |
| `published_product_type` | `string \| null` | Publish snapshot | Phase 6.3 / PR #40 |
| `published_description` | `string \| null` | Publish snapshot | Phase 6.3 / PR #40 |
| `published_seo_title` | `string \| null` | Publish snapshot | Phase 6.3 / PR #40 |
| `published_meta_description` | `string \| null` | Publish snapshot. Column-name mismatch (`seo_description` legacy ↔ `published_meta_description` new) is intentional per Decisions Log v1.1 — don't "fix" it. | Phase 6.3 / PR #40 |
| `published_product_schema` | `Record<string, unknown> \| null` | Publish snapshot (JSONB) | PR #44 |
| `published_faq_schema` | `Record<string, unknown> \| null` | Publish snapshot (JSONB) | PR #44 |
| `published_spec_table` | `Record<string, string> \| null` | Publish snapshot (JSONB) | PR #44 |
| `published_faqs` | `Array<{question, answer}> \| null` | Publish snapshot (JSONB) | PR #44 |
| `published_trust_signals` | `string[] \| null` | Publish snapshot (JSONB) | PR #44 |
| `published_image_alt_texts` | `string[] \| null` | Publish snapshot — positionally aligned with the 4 `worker_photo_*` columns | PR #45 |
| `worker_condition_type` | `'Used' \| 'New' \| null` | Worker upload (`/team` Used/New choice) | PR #47 (Phase 6.5b.1) |
| `worker_condition_grade` | `'Excellent' \| 'Good' \| 'Fair' \| null` | Worker upload (`/team` grade choice for Used) | PR #47 |
| `admin_condition_grade` | `'Excellent' \| 'Good' \| 'Fair' \| null` | Admin override at approve time | PR #47 |
| `ai_barcode_extracted` | `string \| null` | AI extraction from barcode photo | PR #47 |

**Known gap:** no `admin_condition_type` override column exists. If admin ever needs to flip Used↔New at approve time, a future schema migration adds the column and the public-side read pattern becomes `admin_condition_type ?? worker_condition_type` (currently `mapCondition()` in `/api/feed/route.ts` reads only `worker_condition_type`).

`published_internal_link_targets` is referenced in `admin-pending-publish.ts` override keys but the column **does not exist** in the migration. PR #45 deliberately did not add it — derives similar-item tiers from `published_brand`/`published_category`/`worker_shop_id` instead, which carry the same information without a redundant JSONB column. Cleanup of the dangling override-key reference is a Phase 9 housekeeping item.

### Phase 6.5b/6.6 operational notes (Hamzah Option A acceptance — 2026-05-12)

These regressions were considered during the 6.6 audit and explicitly accepted. Future sessions should treat them as the operational reality, not bugs to fix unprompted:

- **Legacy `/admin` Live/Sold/Hidden tabs** render items approved after 6.6 with blank product titles, empty categories, and no condition badges. `AdminItems.tsx` reads `item.item_name`, `item.category`, `item.condition` directly. After 6.6 those columns are `''` / `''` / `null` for new approvals (worker insert sets the NOT NULL columns to empty strings; the mirror that used to fill them is gone). Acceptable because the locked workflow is `/admin/pending` and items remain identifiable by photo + price + shop badge. Migration of legacy `/admin` to canonical sources deferred to Phase 9 or a dedicated cleanup PR.
- **Legacy `/admin` Edit form** (`action='edit'` at `src/app/api/admin/items/route.ts:180-199`) still writes to legacy columns only. Those edits no longer surface on the public site. Admins should use `/admin/pending` re-approval flow for edits that need to reach customers.
- **`admin_price_aed` and `admin_negotiable` overrides don't propagate to the public site.** Worker insert populates `sale_price` and `negotiable` once at submit; the mirror block (now deleted) was the only writer that overwrote them with the admin override on approval. With the mirror gone, those overrides stop at the `admin_*` column. Public site continues to render the worker-submitted price and negotiable flag. Fix scoped for a future PR if/when admin overrides become an active workflow need.

### New dependencies added in Phase 6.4

- `yet-another-react-lightbox@^3` (~30 KB gzipped) — first image-display library in the repo. Imported only by `src/app/item/[id]/item-detail-client.tsx` for the customer-facing photo lightbox. Chosen over hand-rolled for built-in accessibility (focus trap, Escape, keyboard arrow nav, `aria-modal`, body scroll lock).

### SEO state as of 2026-05-12 (Hitachi reference row)

Google Rich Results Test on `/item/4cea5546-1da6-48cb-b6c2-bf7a61232278` returns **5 valid schema items**: Product snippets, Merchant listings, Breadcrumbs, FAQ, Organization. With Phase 6.5 / 6.6 complete, the public site is now positioned for the next architectural phase: SEO / AEO / GEO schema upgrades. Recommended ordering for the deferred warnings:

1. **Organization-level `aggregateRating`** — highest-visibility first win. Lifts the 2,390+ Google reviews across the 5 shops into the Organization schema, lights up gold stars next to "Bufaisal" in Google search, and unblocks both the Product / Merchant snippets warnings simultaneously. Store-level reviews are the correct pattern for used-goods marketplaces (per-product reviews don't scale and don't match Bufaisal's catalog turnover). One-file change in `src/app/page.tsx` Organization schema block.
2. **`ItemList` JSON-LD on `/shop`** — currently emitted client-side in `shop-client.tsx:163-193`; move to SSR so crawlers see it in initial HTML.
3. **`CollectionPage` schema on `/categories`** — adds machine-readable structure to the 8-category landing page.
4. **Merchant Listings `shippingDetails` + `hasMerchantReturnPolicy`** — unlocks Google Shopping eligibility. Goes into `augmentProductSchema()` at render time.
5. **Organization `postalCode` + `streetAddress`** — fills the remaining Organization warning.

See `.claude/handoffs/2026-05-12-post-6.6-seo-upgrades-start.md` for the full next-session brief.

## Phase 7 — Complete (2026-05-14)

Phase 7 widened the structured-data surface for SEO / AEO / GEO. Full context: [`docs/phase-7-handoff.md`](docs/phase-7-handoff.md). Per-PR audits: [`docs/phase-7-schema-audit.md`](docs/phase-7-schema-audit.md) (the inventory that opened the phase), plus one audit per PR (`docs/phase-7-pr53-audit.md` through `docs/phase-7-pr56-audit.md`).

### 4 PRs merged

- **PR [#52](https://github.com/nonstophamzah/bufaisal-website/pull/52) — Merchant Listings eligibility.** Added `shippingDetails` (array of 7 per-emirate entries) + `hasMerchantReturnPolicy` (Appliances-only, 7-day finite window, `ReturnInStore` + `FreeReturn`) to Product JSON-LD via `augmentProductSchema()`. Both nest under `Offer`. 11 vitest cases in `src/__tests__/lib/augment-product-schema.test.ts`. Per-emirate rates: Ajman 85 / Sharjah 145 / Umm Al Quwain 120 / Dubai 240 / Ras Al Khaimah 240 / Fujairah 265 / Abu Dhabi 300 AED.
- **PR [#53](https://github.com/nonstophamzah/bufaisal-website/pull/53) — 5-shop LocalBusiness split + Organization address.** Replaced the single collapsed LocalBusiness with 5 sibling entities (per-shop geo + GBP-sourced `aggregateRating` for 1,442 / 281 / 582 / 47 / 49 reviews = **2,401 total**). Added missing `streetAddress` + `addressRegion` + `postalCode='00000'` to root Organization in `layout.tsx`. Fixed pre-existing bugs: `openingHours` 22:00 → 23:00, `priceRange` `'AED'` → `'AED 50 - AED 5000'`. Data lives in `src/lib/local-business-schema.ts`.
- **PR [#54](https://github.com/nonstophamzah/bufaisal-website/pull/54) — ItemList SSR migration.** Moved `ItemList` JSON-LD on `/shop?category=*` from client-side to server-side; deleted the CSR `useMemo` in `shop-client.tsx` in the same commit. `/shop` only — homepage `?category=` no longer emits ItemList as a side effect of the shared `ShopClient` deletion (Hamzah-accepted). Shape is byte-identical to prior CSR.
- **PR [#55](https://github.com/nonstophamzah/bufaisal-website/pull/55) — BreadcrumbList on /categories.** 2-level breadcrumb (Home → Categories). Position 2 carries `name` only, no `item` URL — matches the leaf convention in `/item/[id]/page.tsx`. Closes the schema gap the original Phase 7 inventory flagged.

### 2 proposals rejected as vanity schema

- **Organization-level `aggregateRating`** — Google doesn't honor self-declared aggregateRating on Organization for SERP rich results (pulls from its own GBP data). Per-shop aggregateRating on LocalBusiness handles the 2,401 reviews instead. Rejected in PR #53's audit (`docs/phase-7-pr54-audit.md` Section 3).
- **CollectionPage on `/categories`** — not in Google's rich-results gallery, no documented SERP benefit, no measurable AEO/GEO impact. Rejected in PR #56's audit (`docs/phase-7-pr56-audit.md` Section 5 explicit SKIP verdict); BreadcrumbList shipped alone as the audit-approved minimum fix.

### Schema emission map (post-Phase-7)

All page-level schemas are server-side emitted. No client-side JSON-LD remains in the codebase.

| Route | SSR JSON-LD blocks |
|---|---|
| `/` | Organization + WebSite (inherited from `layout.tsx`); FAQPage |
| `/shop` | Organization + WebSite (inherited); 5× LocalBusiness; FAQPage |
| `/shop?category=*` | Same as `/shop` + ItemList for the category |
| `/categories` | Organization + WebSite (inherited); BreadcrumbList |
| `/item/[id]` | Organization + WebSite (inherited); augmented Product (with sku, url, category, seller, shippingDetails[7], hasMerchantReturnPolicy if Appliances); FAQPage; BreadcrumbList |

`/item/[id]` uses the locked `escapeJsonLd()` helper for script-tag breakout safety. Five other inline JSON-LD sites still use the simpler `replace(/</g, '\\u003c')` pattern (`layout.tsx`, `page.tsx`, `shop/page.tsx`, `categories/page.tsx`) — migrate when next touching those files; not urgent.

### Sacred routes — unchanged from Phase 6.6

Same list applies; reaffirmed for Phase 7. The Phase 7 PRs all stayed within the public-marketplace schema surface. `/team`, `/admin`, `/admin/pending`, `/appliances`, `/api/appliances`, `/api/gemini` were not touched.

### Known operational state (Phase 7 carry-forward)

- **3 of 49 visible rows have stored Product JSON-LD** — the 46 pre-Phase-5 legacy rows have `published_product_schema = NULL` and emit no Product block at all on `/item/[id]`. PR #52's shipping + return policy additions only land on rows that already have Product schema. Backfilling the 46 legacy rows (via `src/scripts/process-backlog.ts --force`) is the single biggest carry-forward SEO opportunity — see `docs/phase-7-handoff.md` Section 6.
- **`admin_price_aed` and `admin_negotiable` overrides remain dormant** — public site renders worker-submitted price + negotiable flag. Carry-over from Phase 6.6's mirror deletion. Fix scoped when admin overrides become an active workflow.
- **Legacy `/admin` Live/Sold/Hidden tabs still render new approvals with blank `item_name` / `category` / `condition`** — locked workflow is `/admin/pending`. Cleanup deferred to Phase 9.
- **Shops D + E share GPS coordinates** (`25.3994663, 55.4993168`) in `local-business-schema.ts` — physically adjacent units; distinct names + `sameAs` GBP URLs disambiguate them for Google.

## Environment Variables

```
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY
ANTHROPIC_API_KEY
NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME
ADMIN_PIN_HASHES          # JSON array: [{"hash":"$2a$10$...","name":"Admin"}]
NEXT_PUBLIC_FB_PIXEL_ID
NEXT_PUBLIC_WHATSAPP_NUMBER
NEXT_PUBLIC_BASE_URL      # Phase 4: e.g. https://bufaisal.ae. Used by /api/team/items to call /api/items/[id]/generate-listing internally.
INTERNAL_API_SECRET       # Phase 4: random 40-char string. Bearer auth for /api/items/[id]/generate-listing AND /api/cron/cleanup-stuck-processing.
JOBS_SECRET               # LEGACY: still set, used only by the no-longer-called /api/jobs/generate-listing. Safe to remove in Phase 9 cleanup.
CRON_SECRET               # OPTIONAL: if set in Vercel env, Vercel auto-injects Authorization: Bearer ${CRON_SECRET} on cron triggers. The cron route accepts CRON_SECRET OR INTERNAL_API_SECRET.
```

## Known Issues / Tech Debt (From Full Audit — April 2026)

### SECURITY CRITICAL
1. **shop_items RLS is WIDE OPEN for writes** — anon key can INSERT/UPDATE/DELETE any item. Admin page uses anon client directly instead of API routes. MUST create server-side API routes and lock RLS to SELECT only.
2. **website_config RLS allows anon UPDATE** — anyone can change site settings. Same fix needed.
3. **Gemini endpoint accepts custom prompts from client** — remove `customPrompt`, define all prompts server-side.
4. **Plain text password column still exists** in shop_passwords table — drop it.
- (Items #5 "No middleware.ts" and #6 "No CSP header" from the original audit are now resolved — `src/middleware.ts` exists and CSP is set in `next.config.mjs`. Numbering preserved below for traceability with the original audit doc.)

### ARCHITECTURE
7. **Admin page uses anon Supabase client for CRUD** — must move to API routes like appliance tracker does.
8. **Monster files:** admin/page.tsx (~1200 lines), manager/page.tsx (~600 lines) — need component extraction.
9. **No error boundaries** — unhandled errors crash entire pages.
10. **Inconsistent API pattern** — appliance tracker uses API routes (good), marketplace uses direct Supabase from client (bad).

### SEO
11. **No JSON-LD structured data** on product pages — Google doesn't know these are products.
12. **No LocalBusiness schema** — Google doesn't know you have 5 physical shops.
13. **Sitemap includes /team** (private) but excludes /about and /categories (public).

### PERFORMANCE
14. **N+1 queries on categories page** — 8 sequential queries instead of 1 GROUP BY.
15. **Client-side filtering** — loads 200 items then filters in browser.
16. **Sequential Gemini calls** — should be parallel with Promise.all().

### AGENT-READINESS
17. **No state transition validation on appliance_items** — API accepts any update, no business rule enforcement. (shop_items state machine is now constrained; appliance_items still wide-open.)
18. **No AI auto-fill on appliance intake** — workers manually select everything. Separate from the listing-generator pipeline; appliance tracker still has a typed-input flow.
19. **No end states defined** for appliance_items — items sit in "delivered" forever.
20. **No duplicate barcode detection** on insert.
21. **Phantom states in SQL** — migration defines ready_to_sell, sold, scrapped but code doesn't use them.

### OTHER
22. **Entry/manager codes are plain text** — should migrate to bcrypt.
23. **Rate limiter is in-memory** — resets on Vercel deploy.
24. **No tests** — zero test coverage.
25. **SQL migrations dumped in root** — 12 loose .sql files, no migration tool.
26. **No error monitoring** — no Sentry or equivalent.

See `FULL-AUDIT-bufaisal-platform.md` for the complete 47-issue audit with priority action plan.

### Open follow-up issues filed 2026-05-12 (not blocking Phase 6.7+)

- **[Issue #48](https://github.com/nonstophamzah/bufaisal-website/issues/48) — WhatsApp draft emoji rendering broken** (pre-existing). Draft body shows replacement chars (�) instead of 📦 💰 📍 on WhatsApp Web. Source bytes verified byte-identical to correct UTF-8 (`F0 9F 93 A6` etc.) and unchanged across Phase 6.5b.1; cause is downstream — likely `encodeURIComponent` interaction with `wa.me` handler, or font/rendering on certain client OS. Low priority.
- **Unescaped user input in `.or(…ilike…)` interpolation** at `src/app/page.tsx`, `src/app/shop/page.tsx`, `src/app/shop/shop-client.tsx`. PostgREST escapes URL operands but `,` or `)` in the search term could in theory confuse the filter parser. Low-severity hardening.
- **`condition_notes` has no `published_*` counterpart.** `/item/[id]` reads `item.condition_notes` directly. Worker-controlled free-text field; can stay legacy.
- **Image gallery fallback chain still reads `image_urls` / `thumbnail_url`.** Image-resolution is its own concern (`src/lib/item-image.ts`), distinct from the text canonicalization story.
- **Production baseline (2026-05-12, end of Phase 6.5):** 49 publicly visible rows (`is_published=true AND is_sold=false AND is_hidden=false`), 0 pending awaiting admin approval, 4 hidden, **122 total rows** in `shop_items`. Per-category map for the 49 visible: Appliances 6, Bedroom & Sleep 12, Everyday Essentials 1, Kids & Baby 1, Kitchen & Dining 9, Living Room & Lounge 16, Office Study & Fitness 2, Outdoor & Garden 2. "hitachi" ilike search returns 1 match. Reference baseline for any future cutover that touches public query filters — capture and verify against it the same way 6.5b.2 did.
- **Live category counts (2026-06-21):** inventory has grown well past the 2026-05-12 baseline above. Current visible counts for the prioritized categories: **Bedroom 130, Living Room 60, Dining & Kitchen 19, Office & Fitness 17.** Bedroom and Living Room both exceed `SHOP_PAGE_SIZE` (50) — see the category sort-priority convention below for why that matters.
- **Category taxonomy rename (2026-06-21, migration 023):** 5 of the 8 categories were renamed in both display + data. The category string is the canonical `published_category` value AND the AI's output value, so this was a coordinated DB-migration-first change (migration `023_rename-categories.sql`, run in prod) followed by the code/prompt cutover. Renames: `Bedroom & Sleep → Bedroom`, `Living Room & Lounge → Living Room`, `Kitchen & Dining → Dining & Kitchen`, `Office, Study & Fitness → Office & Fitness`, `Everyday Essentials → Shoe Racks & Shelves` (Appliances, Kids & Baby, Outdoor & Garden unchanged). Slugs renamed to match (`bedroom`, `living-room`, `dining-kitchen`, `office-fitness`, `shoe-racks-shelves`); **old slugs kept as backward-compat aliases** via `CATEGORY_SLUG_ALIASES` + `resolveCategorySlug()` in `constants.ts` — every URL category lookup (SSR `getItems`, `generateMetadata`, `shop-client` active-pill/intro) normalizes through it so indexed `?category=bedroom-sleep` links still resolve. The locked SEO Agent v1.0 prompt taxonomy + decision tree were updated so new AI items emit the new names. NOTE: `Everyday Essentials → Shoe Racks & Shelves` is a label change on what is still the **catch-all default** category (lamps/decor/storage/other map there); the prompt's Step-8 default and product_type vocab keep those items but under the new name.

## What NOT To Do

- Don't use `supabase` (anon client) for writes — always use `supabaseAdmin` on the server
- Don't add new pages without mobile-first responsive design
- Don't hardcode shop names — they come from constants.ts or website_config
- Don't skip rate limiting on new API routes
- Don't create new Supabase tables without RLS policies
- Don't use localStorage for auth state — use sessionStorage (clears on tab close)

## Session discipline

### Memory & handoff discipline

Every session must maintain its own audit trail without being prompted:

1. **At session start:** read `.claude/handoffs/` for the most recent handoff file. If one exists for an in-progress phase, follow it. If unclear, ask Hamzah before proceeding.

2. **During the session:** after any significant change is shipped (PR merged, migration applied, configuration changed), update CLAUDE.md's relevant sections inline — don't wait until session end. Stale CLAUDE.md content is worse than missing content because it actively misleads future sessions.

3. **At session end (or before context window gets risky):** write a new handoff file at `.claude/handoffs/YYYY-MM-DD-phase-X.Y-start.md` covering:
   - Current branch and clean-state confirmation
   - What shipped this session (commit SHAs)
   - What the next sub-step will do
   - Files the next session must read first
   - Subtleties carried forward (deviations, gotchas, parked branches, anything non-obvious)

   Replace the "## Last session handoff" section in CLAUDE.md with a pointer to the new handoff file.

4. **Commit and push the handoff before closing.** An uncommitted handoff is useless — the next session won't have access to it unless it's on origin.

5. **Anything that surprised you this session goes in the handoff.** Future you (or future Claude Code) will need that context. Examples from prior sessions: the `.maybeSingle()` deviation reasoning, the `.gitignore` `.claude/*` carve-out, the no-CLI migration workflow, the diesel WIP parked branch.

The handoff convention is the load-bearing piece that keeps Phase 6 (and future multi-session work) coherent across context resets. Treat it like production code, not optional housekeeping.

## Documentation policy

Significant changes (new features, architectural decisions, schema migrations, locked-in conventions, AI behavior changes) require documentation updates as part of the PR. Doc updates are part of "done."

In-repo docs — update in the same PR:
- CLAUDE.md — extends the inline-update rule from Session discipline
- lib/prompts/*.md — when AI behavior changes
- docs/Bufaisal-Claude-Code-Implementation-Spec-v1_0_1.md — when phase status or implementation details change
- PR description itself — explain what changed and why

External docs — out of repo, but noted in the PR description:
- Bufaisal-Decisions-Log .docx — for locked strategy decisions
- Bufaisal-Website-Architecture .docx — for architectural changes
- Bufaisal-SEO-Agent .docx — for AI behavior / output rule changes

When a PR triggers an external doc update, add a section to the PR description titled "External doc update required" listing which .docx files need updating and what to add. Hamzah maintains the .docx files in his next editing session.

Tiny PRs (typo fixes, dependency bumps, formatting) skip doc updates. Use judgment: if the next Claude Code session would be confused by code that contradicts the docs, the docs need updating.

## Session Log — 2026-06-22

All four shipped direct to `main`, clean tree, HEAD `6150386`.

**Shipped today:**

- **`57b012f` — Category sort priority.** New [`src/lib/category-sort.ts`](src/lib/category-sort.ts). Beds pin to positions 1–19 on Bedroom page 1; sofas/armchairs pin to positions 1–20 on Living Room page 1. Whole-category fetch for prioritized categories, window-slice for others. (See the "Category sort-priority (locked 2026-06-21)" convention above for full invariants.)
- **`bc9215e` — Full category rename + DB migration.** 5 renames: `Bedroom & Sleep → Bedroom`, `Living Room & Lounge → Living Room`, `Kitchen & Dining → Dining & Kitchen`, `Office, Study & Fitness → Office & Fitness`, `Everyday Essentials → Shoe Racks & Shelves`. Old slugs aliased via `CATEGORY_SLUG_ALIASES` + `resolveCategorySlug()` in `constants.ts`. DB migration [`023_rename-categories.sql`](supabase/migrations/023_rename-categories.sql) ran against both `published_category` and legacy `category` columns. 11 files updated, including the locked SEO Agent v1.0 prompt and the sacred `/admin/pending` route.
- **`5d969a1` — Subcategory filter tabs.** Bedroom tabs: All / Beds / Wardrobes / Nightstands / Dressers. Living Room tabs: All / Sofas / Armchairs / TV Stands / Coffee Tables. Filters a full-category pool (not the page-1 window), so low-priority types (e.g. Dressers — 0 of 29 in the page-1 window) show their complete set on click. Infinite-scroll sentinel suppressed during a sub-tab view; empty sub-tab shows a "Show all `<category>`" reset CTA instead of a blank grid. All inside [`shop-client.tsx`](src/app/shop/shop-client.tsx).
- **`6150386` — Mobile scroll fade on subcategory tab bar.** `mask-image` linear-gradient right-edge fade signals more tabs to scroll. Uses the project's existing `hide-scrollbar` utility (the spec's `scrollbar-hide` isn't defined in this project — `tailwind-scrollbar-hide` plugin not installed — so it would've been a no-op).

**Current live category structure** (total rows / visible):

| Category | Total | Visible |
|---|--:|--:|
| Bedroom | 212 | 128 |
| Living Room | 128 | 60 |
| Appliances | 66 | 14 |
| Shoe Racks & Shelves | 54 | 23 |
| Office & Fitness | 40 | 17 |
| Dining & Kitchen | 37 | 19 |
| Kids & Baby | 17 | 6 |
| Outdoor & Garden | 2 | 2 |

**Open items:**

- **Category structure refinement** — Yousuf proposes 10 categories (his 11 minus a split Office/Fitness). Needs cross-referencing against live inventory and competition research before any code.
- **Homepage feed** — currently newest-first. Problem: batch uploads flood the homepage with one item type. Yousuf wants a category-balanced mix. Research Noon, Amazon, Home Centre, Home Box, Danube homepage structure before building.
- **SEO Agent .docx** — external doc still carries the old taxonomy (`Bedroom & Sleep`, etc.). Needs a manual update by Hamzah.
- **Hermes SSL error on DigitalOcean** — unresolved, separate project.
- **Phase 9 cleanup** — not started.
- **Coffee Tables tab in Living Room** — 0 items currently (tab renders an empty state). Will auto-populate when inventory arrives.

**Known pre-existing test failures (not regressions):**

- 3 failures in `gemini.test.ts` — Anthropic mock returning 502. Confirmed identical on clean HEAD. Unrelated to any work done today.

## Last session handoff

**2026-12-10 — Bufaisal Books — LIVE on main (`764c455`), migration 026 run in prod. v2 (cart → WhatsApp, filters, shelves, sold-copy page; Yousuf feedback) LIVE 2026-12-11 (`022eff9`). v3 (orders + 12h holds, approve all, ISBN fix, multi-category, cart-bar fix) LIVE 2026-12-12 (`88f13ea`), migration 027 run in prod. v4 (no-store reads fix holds/sold/counts, front-photo fix, exact-edition ISBN, iOS zoom restored, shelf location — migration 028) on `feat/books-v4`.** **Launch (fees, New/sealed, suggested price, popularity — OFF until API key + re-test, Test-an-ISBN tool, CSV export, Books nav + homepage banner, scale pass) LIVE 2026-12-13, migration 029 run; test books archived.** **Books server code must read through `booksDb()`/`booksPublicDb()` (no-store) — never a plain createClient/supabaseAdmin.** Brief: [`.claude/handoffs/2026-12-10-books-start.md`](.claude/handoffs/2026-12-10-books-start.md). Books live in their own `book_items` table (migration 026) — never in `shop_items` (1000-row homepage cap). New routes `/books`, `/books/[slug]`, `/team/books`, `/admin/books`, `/api/team/books`, `/api/books/[id]/generate`, `/api/admin/books`. Admin approves books one at a time (no bulk approve — locked). WhatsApp uses the furniture number with first line `📚 BOOK ORDER` for respond.io routing.

---


**2026-12-05 — WhatsApp lead source attribution (PR #65, `dd3bca9`).** Brief: [`.claude/handoffs/2026-12-05-whatsapp-attribution-start.md`](.claude/handoffs/2026-12-05-whatsapp-attribution-start.md). Same day: emoji fix (`3ce2b49`, wa.me → api.whatsapp.com, closes #48); source moved from a visible `Ref:` line to `?s=<code>` on the item link (`e5b58fc`); respond.io "Lead Source Capture" workflow **published** + contact field `lead_source` created. Pending: run migration 025 (Hamzah locked out of Supabase MFA — support emailed); team to mark buyers **Converted** in respond.io so Lead Source can be read against sales.

---

**2026-08-17 — Fix 2: pageview inflation, scroll restoration, LCP priority.**
Full brief: [`.claude/handoffs/2026-08-17-fix2-pageview-inflation-start.md`](.claude/handoffs/2026-08-17-fix2-pageview-inflation-start.md).
Four commits direct-to-`main` (`c557ec1`, `a13631c`, `e5a0e41`, `bb910f5`), all
deployed and verified in production.

The GA4/Meta inflation was **not** caused by the cumulative refetch, as originally
assumed — it was `PageViewTracker` keying on the `useSearchParams()` object, plus a
separate script-level double-fire affecting every route. Both fixed; verified live
at exactly one `page_view` + one `PageView` per real load, **delta 0** across a real
infinite-scroll step (`/shop` → `/shop?page=2`, 50 → 100 items) and **delta 1** on a
category change. Back-nav scroll restoration also fixed — it was one CSS line
(`html { scroll-behavior: smooth }`), not the pagination architecture.

**Not started: Defect B** (the cumulative refetch, ~6 MB / 5.68s per scroll step —
real, but invisible to GA4). Recommendation remains **approach B**, not C; the
handoff explains why the stop condition that would have flipped it was falsified,
and records the drift constraint any append-based design must satisfy.

---
SESSION: August 5, 2026 — Site branding + homepage daily shuffle

SHIPPED (all direct-to-`main`, not yet pushed at time of writing — awaiting approval):
- **Part 1 — Favicon set.** Replaced the old default `src/app/favicon.ico` with a
  Bufaisal "BF" monogram (black on yellow #F9D923). Full app-router set:
  `src/app/favicon.ico` (16/32/48), `src/app/icon.png` (512), `src/app/apple-icon.png`
  (180), plus `public/icon-192.png` + `public/icon-512.png` wired through new
  `src/app/manifest.ts` (`/manifest.webmanifest`). All generated by
  `scripts/generate-branding.mjs` (deterministic sharp-based generator, safe to re-run —
  edit the SVGs there and re-run to tweak the mark). Org JSON-LD `logo` in `layout.tsx`
  repointed from the wide `og-image.png` to the square `/icon-512.png`.
- **Part 2 — OG / share images.** Root cause of "share shows latest item's photo": home +
  shop redefined `openGraph` WITHOUT `images`; Next merges `openGraph` shallowly, so the
  layout default was dropped and WhatsApp scraped the first product `<img>`. Fix: created a
  branded yellow 1200×630 card `public/og-default.png` ("BU FAISAL / UAE's Largest Used
  Goods Market — Since 2009") and set `openGraph.images` + `twitter.images` explicitly on
  `layout.tsx` (default), `page.tsx` (home), `shop/page.tsx` (both branches), and
  `categories/page.tsx`. Product pages (`item/[id]`) unchanged — verified they still emit
  the per-product Cloudinary photo as og:image. Old `public/og-image.png` (black card) left
  in place but no longer referenced.
- **Part 3 — Homepage feed: hybrid daily-seeded shuffle** (SUPERSEDES the June-22
  "DO NOT TOUCH interleaveByCategory()" note — Hamzah authorized the change). `interleaveByCategory()`
  in `page.tsx` still round-robins across categories in FEED_PRIORITY order (anti-flood,
  unchanged), but WITHIN each category bucket the order is now a deterministic daily shuffle
  instead of newest-first, so old inventory surfaces instead of staying buried. Seed =
  `YYYYMMDD` in Asia/Dubai (fixed UTC+4); both seed and the "fresh" window flip only at
  Dubai midnight, so the whole-feed order is stable all day → the slice-based `?page=N`
  pagination stays dup/skip-free (verified live: page2 = exact page1 prefix, 0 dups). Mild
  recency boost: items created in the last ~24–48h get their shuffle key multiplied by
  `FRESH_COMPRESSION = 0.35` (compressed toward the front of their bucket, NOT pinned — no
  solid newest-first block; measured ~2.3× top-50 over-representation, longest fresh run at
  top = 0). New pure helpers `hash01()` (FNV-1a + avalanche) and `dailyFeedContext()`.
  "Just Arrived" badge logic untouched. `/shop` + category pages untouched (still recency/priority).

VERIFIED: tsc clean on all touched files (the 1 remaining project error is the pre-existing
untracked `src/scripts/audit-cloudinary-orphans.ts`, not mine); all 6 icon/OG assets serve
HTTP 200; meta tags correct on /, /shop, /categories, /item/[id]; homepage renders with
category balance + Just Arrived badges; no browser console errors. The `>2MB Next data cache`
warning in dev logs is PRE-EXISTING (bare-homepage full-catalog fetch, ~7MB / 500+ rows —
approaching the 1000-row PostgREST cap the June-22 handoff flagged), not a regression.

NOTE for future sessions: the "DO NOT TOUCH: interleaveByCategory()" line in the June-22
handoff block below is now OBSOLETE — the function was intentionally rewritten this session.

---
SESSION: June 22, 2026

SHIPPED:
- feat: category-balanced homepage feed via demand-weighted interleave (commit 17d8fb7)
- Homepage no longer sorts by created_at DESC only
- New interleaveByCategory() helper in page.tsx — pure, deterministic, no DB changes
- Demand priority order: Appliances → Sofas & Seating → Beds & Mattresses → 
  Bedroom Furniture → Dining & Kitchen → Office & Fitness → Wardrobes & Storage → 
  Shoe Racks & Shelves → Kids & Baby → Outdoor & Garden → Everyday Essentials
- Featured items still pin to top before interleave
- Search (/?q=...) keeps recency sort — interleave not applied to search results
- Category pages untouched — existing sort logic unchanged
- fix: update stale Bedroom category string in test fixture (commit 333389a)
- feat: related categories strip on category pages (commit 1b4618a) — 
  static config in constants.ts, new RelatedCategories.tsx component, 
  wired into shop-client.tsx below product grid above FAQ section

KNOWN LIMITATION (future flag):
- Bare homepage fetches full visible catalog on every page request
- PostgREST caps at 1000 rows — feed tail silently truncates above that
- Not actionable today at ~501 items; flag when approaching 800+

NEXT PRIORITIES:
1. Card component audit — grep src/ for old category names (Living Room, Bedroom, 
   living-room, bedroom) in .ts and .tsx files. Fix any hardcoded references.
2. Related categories strip — horizontal "You might also like" on category pages. 
   Static config, no DB changes.
3. Click-behavior feed reshuffling — session-level only, no user accounts needed. 
   Build after card audit and related categories strip.

DO NOT TOUCH:
- Sacred routes: /team, /admin, /appliances, /api/appliances
- The 11-category structure
- Migration 024
- The slug alias chain
- interleaveByCategory() — working, do not refactor
---

- **2026-06-22 (category split, 8 → 11)** — Split `Living Room` → Sofas & Seating and `Bedroom` → Beds & Mattresses / Wardrobes & Storage / Bedroom Furniture; added Everyday Essentials as a real catch-all category. Full brief: [`.claude/handoffs/2026-06-22-category-split-restructure-start.md`](.claude/handoffs/2026-06-22-category-split-restructure-start.md). Six commits direct-to-`main` (`fe318e3`..`d5a3614`) + handoff, HEAD `29c7ad4`, clean. **Migration `024_split-categories.sql` already run in prod** (do not re-run). 11 locked categories now: Sofas & Seating, Beds & Mattresses, Wardrobes & Storage, Bedroom Furniture, Dining & Kitchen, Appliances, Office & Fitness, Kids & Baby, Outdoor & Garden, Shoe Racks & Shelves, Everyday Essentials. `resolveCategorySlug` is now 2-hop transitive (`bedroom-sleep → bedroom → bedroom-furniture`); don't revert or modify existing aliases. Next priorities: card-component old-slug cleanup, homepage feed rebalancing, related-categories strip.

- **2026-06-20** — Search UX hardening + synonyms + cover-photo data audit. Full brief: [`.claude/handoffs/2026-06-20-search-flash-synonyms-cover-audit-start.md`](.claude/handoffs/2026-06-20-search-flash-synonyms-cover-audit-start.md). All direct-to-`main`, HEAD `385eca4`, clean.
  - **Category redirect now uses `window.location.href`** (full reload) — `ddaccf0`, after 5 commits failed to fix a same-route stale-result flash (root cause: flushSync commits `loading=true` but can't force a browser paint before a fast SSR response replaces it). Don't revert to `router.push`. Redirect is submit-only (`a5c08d2`) and carries only `category`+`redirectedFrom`, never `?q` (`385eca4`).
  - **Search synonym map** (`0b4e183`, `src/lib/search-synonyms.ts`): query-only canonicalization, data-driven. Catalog uses `ac`/`tv` (long forms `air conditioner`/`television` return 0 rows), so synonyms map TO the short forms. `fridge→refrigerator`, `washer→washing machine`, `couch→sofa`, `closet→wardrobe`, etc.
  - **Appliances category triggers reduced to `['appliances','appliance']`** (`bf4ce33`, `290c6dd`) — all specific product terms fall through to keyword search so shoppers see just those products, not the 22-item category.
  - **Cover-photo data fix (Hamzah-run SQL, no app code):** `worker_photo_brand_url` is a misnomer — slot 1 was relabeled Brand→Full Item on 2026-06-15 (`ffb0f59`) without migrating the column, so pre-cutover rows had the brand plate as the cover. 48 visible old rows backfilled `thumbnail_url`/`image_urls[1]` = `worker_photo_2_url`. Do NOT rename the column.
- **2026-06-18** — Shop search-redirect + back-nav scroll fix. Full brief: [`.claude/handoffs/2026-06-18-shop-search-and-back-nav-start.md`](.claude/handoffs/2026-06-18-shop-search-and-back-nav-start.md). All committed directly to `main` (no PRs), HEAD `08eea5e`, clean.
  - **Category-name search redirect** hardened: synonym map expanded (`376ecec`), keyword-vs-redirect race fixed (`fe5a65e`), and `detectCategorySlug`/`CATEGORY_SEARCH_TRIGGERS` extracted to `src/lib/category-search.ts` so the **Navbar** search now routes through it too (`a8593d1`) — the Navbar previously bypassed redirect detection entirely.
  - **"Showing X for 'term'" redirect label** (`edf1ead` + `cd5d4c6`): matched term carried as a display-only `redirectedFrom` URL param (never feeds the filter); search box cleared on redirect; label dismissible. Read the handoff — Hamzah reversed the "keep term in box" approach twice; the final state is the label.
  - **Back-button scroll fix** (`08eea5e`): shop feed is now **URL-driven** — `?page=N` depth, SSR `getItems(category, q, page)` returns pages 1..N in one shot, `loadMore` = `router.replace('?page='+next, {scroll:false})`, category/search use `router.push`, `activeCategory`/`pageNum` read from URL (removed `setActiveCategory`). Two items still need real-browser verification (scroll-restoration timing under `force-dynamic`; deep-page payload size) — see handoff.
- **2026-05-14** — Phase 7 COMPLETE. Four PRs merged in three days: PR #52 (Merchant Listings — shippingDetails[7] + hasMerchantReturnPolicy), PR #53 (5-shop LocalBusiness split + Org address completeness), PR #54 (ItemList SSR migration on `/shop`), PR #55 (BreadcrumbList on `/categories`). Two proposals explicitly rejected as vanity schema: Organization-level `aggregateRating` (Google doesn't honor it for SERP) and CollectionPage on `/categories` (not in rich-results gallery). 2,401 GBP reviews now surfaced via per-shop LocalBusiness aggregateRating.
- Next session: passive — let Phase 7 land in Google Search Console for 30 days before adding more schema. Ranked post-Phase-7 options in [`docs/phase-7-handoff.md`](docs/phase-7-handoff.md) Section 6. Highest material lift is backfilling the 46 legacy rows that lack `published_product_schema` (3 → 49 rows with Product JSON-LD); easiest small win is fixing the WhatsApp emoji bug ([Issue #48](https://github.com/nonstophamzah/bufaisal-website/issues/48)).
- **2026-06-15** — Admin dashboard (`/admin`) improvements, [PR #64](https://github.com/nonstophamzah/bufaisal-website/pull/64) merged. Migration 022 (`supabase/migrations/022_add-sold-channel.sql`) is **live in production**.
  - `shop_items.sold_channel` column added: TEXT, nullable, `'online'`/`'shop'` (CHECK-constrained, NULL on rows sold before the column). Added to the `ShopItem` interface.
  - "Mark as Sold" split into **Sold Online** / **Sold in Shop** (bulk toolbar + per-row). Surgical new actions `mark_sold_online` / `mark_sold_shop` in `/api/admin/items` + `/api/admin/items/batch` set `is_sold=true` + `sold_channel`. Sold-tab badge: Online=blue, In Shop=green.
  - Admin item list has a client-side **search bar** (barcode OR item name, case-insensitive); select-all scoped to the filtered view.
  - `created_at` date (`DD MMM YYYY`) now shown on every admin item row.
  - Dependency-free **photo lightbox** on row thumbnails (Escape/backdrop/✕ close, arrow-key nav over existing photo URLs).
  - `ALLOWED_DELETERS` in `/api/admin/items/batch/route.ts` now includes `'Admin'` (the only real `ADMIN_PIN_HASHES` names are `Admin` + `Humaan`; the other allowlist entries don't match any PIN).
