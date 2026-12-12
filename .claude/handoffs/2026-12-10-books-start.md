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
