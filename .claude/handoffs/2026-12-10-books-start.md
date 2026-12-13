# 2026-12-10 — Bufaisal Books (bufaisal.ae/books)

Branch: merged to `main` at `764c455` and deployed to production 2026-12-10. Migration 026 run in prod the same day. Hamzah: "will do changes as we learn".

## What it is
Sell the shop's thousands of used books online at bufaisal.ae/books. Instagram (separate books account) links straight to /books. Orders go to WhatsApp on the SAME number as furniture (+971 58 593 2499), with first line `📚 BOOK ORDER` so a respond.io workflow can route them to the books staff member.

## Locked decisions (Hamzah, 2026-12-10)
- **Separate storage.** Books live in `book_items` + `book_audit_log` (migration 026). NOT in `shop_items` — the homepage fetches the whole shop_items catalog against the 1000-row PostgREST cap, so thousands of books would silently push furniture off the homepage.
- **Same structure as furniture:** worker upload → background ISBN lookup + AI → admin approves → live → sold.
- **Admin approves ONE AT A TIME.** No "approve all" until the flow is proven. Don't add bulk approve unprompted.
- **Same WhatsApp number** as furniture.
- **v1 has no cart/checkout/holds** (Yousuf's spec PDF had them). One WhatsApp button per book.
- Zero changes to furniture files. Sacred routes untouched; new routes are NESTED: `/team/books`, `/admin/books` (they inherit the `/team` and `/admin` prefix rules for noindex, robots, GA/Clarity/attribution exclusion and admin no-store headers — no list edits needed).

## Files
- `supabase/migrations/026_books.sql` — tables, RLS (anon reads status='published' only), indexes.
- `src/lib/books.ts` — categories (EN/AR), price tiers, ISBN validation, slugs, WhatsApp URL builder, JSON-LD escape. Client-safe.
- `src/lib/book-lookup.ts` — Google Books → Open Library (server). Optional `GOOGLE_BOOKS_API_KEY` env raises the quota.
- `src/lib/book-prompt.ts` — `book-listing-v1` prompt (TS constant, no next.config change).
- `src/lib/books-server.ts` — audit log, kickoff (waitUntil), stuck-row rescue.
- `src/app/api/team/books` — worker submit (shop session token) + today counter.
- `src/lib/book-generate.ts` (+ thin internal route `src/app/api/books/[id]/generate`) — runs IN-PROCESS via waitUntil (no HTTP hop, so it works on preview deploys). Haiku reads ISBN from back photo if missing → lookup → Sonnet listing → 'pending'. Every failure still lands in 'pending' with flags.
- `src/app/api/admin/books` — list + save/approve/reject/regenerate/mark_sold_online/mark_sold_shop/unpublish/relist.
- `src/app/team/books` — staff upload (back cover → on-device ISBN detect via BarcodeDetector on Android; iPhone falls back to AI reading the photo; ISBN box accepts Bluetooth scanners).
- `src/app/admin/books` — admin screen.
- `src/app/books`, `src/app/books/[slug]` — public pages, Book+Product JSON-LD, BreadcrumbList, ItemList.
- `src/app/sitemap.ts` — books appended (best-effort; skipped if table absent).

## Before go-live (Hamzah)
1. Run `026_books.sql` in Supabase SQL Editor (MFA lockout was pending on 12-05 — 025 also still unrun).
2. Approve push → Vercel preview → test on phone: upload 5 books, approve, check /books, WhatsApp message.
3. respond.io: workflow "Books routing" — Conversation Opened, last incoming message contains `📚 BOOK ORDER` → assign to the books staff member.
4. Decide whether the Navbar gets a "Books" link (not added — Navbar is shared furniture chrome).

## Known gaps / next
- Mark sold is admin-only (same as furniture). If the books guy needs it, give him a scoped action.
- No price/condition/language filters yet; search is ilike on title/author/ISBN/series.
- Pre-existing test failures (gemini x3, constants "8 categories") are unrelated.

## v2 — 2026-12-11 (Yousuf feedback, branch `feat/books-v2`)
Shipped from Yousuf's list: books header strip + cart icon/count; cart in localStorage (`src/lib/book-cart.tsx`) with availability re-check (sold books grey out); `/books/cart` order form (name, delivery/pickup, emirate, area, note) → ONE WhatsApp message (`buildCartWhatsAppUrl`), books listed with `#<slug-suffix>` codes; filters/sort/counts in URL (`parseBookFilters`/`booksHref`); hide empty categories; landing shelves (Just added / AED 10 / Children's); live search (2+ chars, 350ms debounce); "Ask us for this book" WhatsApp on no results; Instagram empty state (`BOOKS_INSTAGRAM_URL` = main account until books account exists); 2:3 cards; zoom/swipe lightbox; uploader note shown; Read more; condition guide; sold/removed copies render "No longer available" + similar (noindex) instead of 404; book meta keywords; Footer `variant="books"` (all UAE, "after order confirmation"); **site-wide: pinch-zoom re-enabled** in `layout.tsx` viewport.
Deliberately NOT built (wait for order volume): delivery fee anywhere (Hamzah 2026-12-11: don't mention it), holds, order numbers/table, confirmation page with order no., admin reply templates, payment-method picker, typo-tolerant search, age-group filter.

## v3 — 2026-12-12 (Hamzah feedback after first live uploads, branch `feat/books-v3`)
**Migration 027 must run BEFORE this code deploys** (code selects `published_categories`, calls `create_book_order` / `release_expired_book_holds`).
- **Orders + 12h holds:** checkout POSTs `/api/books/orders` → `create_book_order()` (locks rows FOR UPDATE; book status → `held`, `held_order_id`, `held_until`). Held books vanish from the site (anon RLS = published only). Confirmation screen shows FB-#### and a tap-to-open WhatsApp button (user gesture — mobile blocks auto app-switch). Message first line `📚 BOOK ORDER FB-1042` (routing marker unchanged as a prefix). Customer mobile is required (`normalizeUaeMobile`).
- **Expiry without cron:** `release_expired_book_holds()` runs on every /books render, book page, admin list/orders call and new order.
- **Admin Orders tab** (`/api/admin/books/orders`): Sold (books → sold/online), Cancel (→ back on sale), Extend +12h; phone + WhatsApp links.
- **Approve all:** approves pending books with NO ai_flags; flagged ones stay for one-by-one review.
- **ISBN:** instant preview at upload (`/api/team/books/isbn`: Haiku reads back photo or looks up typed ISBN → shows title/author); admin "Save & look up" writes `admin_isbn` and re-runs generation (generation uses `admin_isbn ?? worker_isbn`).
- **Uploads:** per-slot upload state + instant local preview; next photo can be shot while the previous uploads.
- **Multi-category:** 18 categories; `ai_/admin_/published_categories text[]` (first = primary, max 4); public filter + counts use array contains; "You might also like" = category overlap ranked by shared count. Prompt bumped to `book-listing-v2`. Trigger backfills `[published_category]` for any row missing the array.
- **Cart bar bug:** shared Navbar is ~95px (trust strip), not 64px — bar was hidden behind it on mobile AND desktop. `BooksHeader` now measures the nav bottom (ResizeObserver) and renders a spacer; book pages use `pt-5` not `pt-32`. Verified with headless-Chrome screenshots at 390px and 1280px.
- Removed the per-book "Ask" WhatsApp button (cart is the only order path; "Ask us for this book" on empty search stays).
- Existing 5 live books keep their single category until edited (no live-edit UI yet).

## v4 — testing fixes + shelf location (2026-12-12, branch feat/books-v4)

Hamzah's live testing found these. Causes and fixes:

1. **Held/sold books still on /books; new books missing from "All" + "Just added"; category counts wrong.** Next's data cache served stale PostgREST reads to the server components. `dynamic='force-dynamic'` alone does NOT stop it (same trap as PR #34). A category URL showed the new books only because its query URL was new, so it missed the cache. Fix: every books server read/write now goes through `booksDb()` / `booksPublicDb()` in `src/lib/books-server.ts` (fresh client, fetch wrapper with `cache:'no-store'`), plus `revalidate=0`, `fetchCache='force-no-store'` and `noStore()` on `/books` and `/books/[slug]`. The database itself was always correct: holds and sold worked, the pages just showed old data.
2. **Front photo "did nothing" the first time.** `PhotoSlot` was a component defined inside the page, so React remounted it on every re-render. When the back-photo upload finished while the camera was open, the front `<input>` was destroyed and the new photo was dropped. Fix: it is now a render function (`renderPhotoSlot`).
3. **Correct ISBN on upload, different one in admin.** Google Books `q=isbn:` can return another edition first (same title, different ISBN). Fixes:
   - The lookup now prefers the exact edition (maxResults=5).
   - It never takes another edition's ISBNs.
   - Publish uses the worker/admin-scanned ISBN first.
   - The admin card shows the worker ISBN, a note when the database matched another edition, AI flags in plain English, and a fixed error banner (the old inline banner sat at the page top, out of view).
4. **iOS zoom on checkout fields.** My v2 removal of `maximumScale:1` / `userScalable:false` (layout.tsx) made iOS auto-zoom into every input under 16px, site-wide, including `/team` and `/appliances`. Restored. Books inputs are also `text-base` now. Photo zoom stays inside the lightbox.
5. **Shelf/box location** (migration **028**: `book_items.shelf_location`, text, max 30 chars):
   - Required on upload and remembered on the phone between books.
   - Editable in admin: Pending card, and the 📍 button on Live/Sold rows (`set_location` action, any status).
   - Searchable in admin; shown per book in Orders.
   - Added to the WhatsApp order message as `📍B3` after each `#code`. The order API reads it server-side after reserving; it is never on public pages.

Deploy order: migration 028 first, then push. Code inserts and selects `shelf_location`.

## Launch build (2026-12-12, branch feat/books-launch) — Yousuf/Hamzah launch spec

Hamzah's conditions:
- Deploy straight to live.
- DB backup before any migration (029 step 0 creates `backup_20261212_*` copies).
- Additive-only DB changes.
- The "Test an ISBN" report comes before the Popular flag goes live.
- Live test orders: Ajman / Dubai / 200+.
- Furniture regression check, plus rollback steps.

Changes:
- **Migration 029** (additive): `New` grade (CHECK widened); pricing/popularity columns on `book_items`; `delivery_fee_aed` + `total_aed` on `book_orders`; `book_settings` table (RLS on, no policies) seeded with fees, max-without-approval 40, and popular `{enabled:false, 1000, 500}`.
- **`src/lib/book-pricing.ts`** (pure; used by upload, AI job, admin and the test tool):
  - Rule order: keep-in-store → base tier → popular +1 → caps.
  - `priceNeedsApproval` (Approve all skips these), `deliveryFee`, `factsFromBookRow`.
- **Lookup** adds Google `ratingsCount`, Open Library want-to-read (`/works/<id>/bookshelves.json`), OL `physical_format`, and the AED list price (Google only, rarely present; the sticker field carries the 50% rule).
- **Upload:**
  - "New / sealed" condition.
  - Sticker price field, required for New.
  - Paperback/Hardcover toggle when the lookup has no format.
  - Suggested price pre-selected, with a one-line reason.
  - Red "Keep in store" box with an override button.
  - Popular banner, shown only when popularity is ON.
- **Admin:**
  - "Settings & test" tab: fees, threshold, max price, popularity switch + thresholds + flag log, and the Test-an-ISBN tool with the 10-book sample + "Copy report".
  - Pending card: suggestion/reason, keep-in-store, needs-approval warnings, Popular badge + raw numbers + toggle (`set_popular`).
  - Orders: fee + total.
- **Cart:**
  - Per-emirate fee (Al Ain added to `UAE_EMIRATES`), free from 200, pickup free.
  - "Add AED X more for free delivery" nudge and a total.
  - The order API recomputes the fee server-side and writes it to the order.
  - The WhatsApp message shows fee + total.
- **Public:** "⭐ Popular pick" badge (card + page) from `published_popular`; New → `NewCondition` in JSON-LD.
- **Main site** (approved exception): "Books" nav link in `Navbar.tsx`; `BooksBanner` on the homepage through a new optional `topBanner` prop on `ShopClient` (/shop passes nothing → unchanged).
- **Not done (Hamzah said wait):** the "All" count on /books sums the category counts, so it double-counts multi-category books.

### Scale pass (2026-12-13, same branch) — 100–150 uploads/day, thousands of books
- **ISBN cache.** `book_isbn_cache` table + `lookupIsbnCached()` in books-server, used by the upload preview, the AI job and the test tool.
  - A found book is never fetched again.
  - A partial result (one source timed out) is retried after 1 day; a real not-found after 7 days.
  - Source failures are never cached.
- **Lookup timeout** 8s → 5s, with one retry on 429/5xx. Save never waits for the lookup or the AI (both run in `waitUntil`).
- **Photos:** max 300 KB (was 400).
- **Indexes (029 §5b):** feed (published_at), price sort, published ISBN, trigram GIN on title/author/ai_title (`pg_trgm` in the `extensions` schema).
- **Counts:** `book_category_counts()` RPC — one query instead of 18, plus a distinct `total`. This also FIXES the "All" double-count (`counts.__all`).
- **Sitemap:** books paged 1000 at a time (was silently capped at 1000).
- **Admin list:** 50 per page with "Load more". Explicit columns (no `lookup_raw` / stored schema).
- **Approve all:** batches of 40 with an `after` id cursor; the client loops.
- **Load test:** local Postgres 16 with migrations 026–029, then pgbench (50 runs per query). Tried running the full app locally; downloading the PostgREST binary was blocked by auto-mode, so only the database was tested.
  - At 2,000 books every page query took 0.9–2.8 ms.
  - At 10,000 books the worst was 12.8 ms (search).
  - Dummy rows deleted.
- **Pending:** `GOOGLE_BOOKS_API_KEY` must be created by Hamzah and added in Vercel.

### Launch status (2026-12-13 00:51 Dubai) — LIVE on main
- Migration 029 has been run in prod; it created the `backup_20261212_*` tables.
- Live deploys: `e8791ab` (launch + scale), then a fix removing the low-popularity → AED 10 rule (Open Library matched the wrong record: Rich Dad Poor Dad showed 4 want-to-reads), then the CSV export (Settings & test → Download data).
- Hamzah placed 3 live test orders (Ajman 20 / Dubai 25 / 200+ free); all correct.
- All test books were archived by SQL (`admin_removed_reason='test'`). /books is empty and ready for real stock.
- **ISBN test report:** Google returned nothing (no key, so most likely rate-limited). Open Library want-to-read is a good popularity signal: threshold **500** catches every bestseller and not the textbook.
- **Next:**
  1. Hamzah adds `GOOGLE_BOOKS_API_KEY` in Vercel. Redeploy after he adds it, because env vars only load on deploy.
  2. Re-run the test report, plus one Arabic ISBN.
  3. Switch Popular ON in settings.

## v5 (2026-12-13) — from Hamzah's real 3-book upload test. Migration **030**.
- **Not-in-catalogue books** (Sunrise on the Reaping, 9780702350306, was saved with no title):
  - Prompt v3 reads the title/author from the cover and the summary from the back blurb; the summary may be null.
  - If the write-up still fails, a Haiku `readTitleFromCover()` fills ai_title/ai_author and adds the flag `title_from_cover`.
  - Approval is now blocked without an **author** too (as well as title and summary).
- **Popular = Open Library ≥ threshold (default now 100; 030 sets the live row to 100) OR an AI "widely known" verdict.**
  - The verdict comes from `book-ai.ts checkWidelyKnown`, Haiku, a strict prompt, cached per ISBN in `book_isbn_cache.ai_widely_known*`.
  - The reason names the trigger: "Open Library: N want-to-reads + AI: …".
  - Arabic: catalogue numbers are ignored, but the AI can flag.
  - The verdict also runs in the upload ISBN preview (so the banner shows on upload) and in the test tool.
- **Re-check books** (admin Settings & test → `action:'recheck'`):
  - Runs in batches of 8 with an id cursor over pending/published/held books.
  - Refreshes lookup_*, adds a cover title only when missing (ai_* columns only), re-runs the AI popular check, and recomputes the suggestion + `published_popular` (`admin_popular` wins).
  - **Never changes a price**; it lists books whose suggestion is now higher.
- **Upload speed** (`src/app/team/books/camera-sheet.tsx`):
  - In-page camera via `getUserMedia`, with a live EAN-13 scan: native `BarcodeDetector`, or `@zxing/browser` (dynamic import, iPhone path).
  - The shutter grabs a 1600px JPEG frame, so there's no iOS "Use Photo" step.
  - Back → front auto-advance. "Phone camera" falls back to the native picker.
  - Verified headless with a fake camera feed of a 9780702350306 barcode: ISBN found in 263 ms on the zxing path.
  - Header no longer shows "Shop A". Price is tiers + "Custom" (the input only appears after Custom). The Save button shows what's missing.
- **Instagram:** `BOOKS_INSTAGRAM_URL = instagram.com/bufaisal.books`, shown on the books hero line and in the books footer.
- New dependencies: `@zxing/browser@0.1.5`, `@zxing/library@0.21.3`. These load only inside the camera sheet.
