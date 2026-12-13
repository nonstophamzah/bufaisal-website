// Books admin API — used by /admin/books.
//
// Same admin PIN session as /admin (verifyAdmin bearer token). Writes only
// to book_items / book_audit_log; the furniture admin endpoints are not
// touched.
//
// GET  ?status=pending|published|sold|archived|processing  → list
// POST { action, id, edits? }
//   save         — store admin_* overrides, stay pending
//   approve      — admin_* ?? ai_* ?? lookup_* → published_*, status=published
//   reject       — status=archived
//   regenerate   — re-run lookup + AI (pending rows only)
//   mark_sold_online | mark_sold_shop — status=sold
//   unpublish    — published → archived (e.g. lost, damaged)
//   relist       — sold/archived → published (mistakes)
//
// Approval is ONE book at a time (no bulk approve yet — decided 2026-12-10).

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { isbn10to13 } from '@/lib/book-lookup';
import { unstable_noStore as noStore } from 'next/cache';
import { rateLimit } from '@/lib/rate-limit';
import { verifyAdmin } from '@/lib/verify-admin';
import {
  BOOK_GRADES,
  buildBookSlug,
  cleanBookCategories,
  isValidIsbn,
  normalizeIsbn,
  type BookGrade,
  cleanShelfLocation,
} from '@/lib/books';
import { getBookSettings, kickoffBookGeneration, lookupIsbnCached, releaseExpiredBookHolds, writeBookAudit } from '@/lib/books-server';
import { readTitleFromCover, widelyKnownCached } from '@/lib/book-ai';
import { detectKind, factsFromBookRow, priceNeedsApproval, suggestBookPrice } from '@/lib/book-pricing';

export const dynamic = 'force-dynamic';
// Background lookup + AI runs inside this function via waitUntil().
export const maxDuration = 120;
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const NO_STORE = { 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0' };
const ADMIN_PAGE_SIZE = 50;
const ADMIN_LIST_COLUMNS =
  'id,created_at,updated_at,status,worker_id,worker_shop_id,worker_isbn,worker_condition_grade,worker_price_aed,worker_note,worker_photo_front_url,worker_photo_back_url,worker_photo_3_url,lookup_source,lookup_isbn_10,lookup_isbn_13,lookup_title,lookup_subtitle,lookup_authors,lookup_publisher,lookup_published_date,lookup_page_count,lookup_language,lookup_categories,lookup_cover_url,ai_title,ai_subtitle,ai_author,ai_category,ai_format,ai_language,ai_series_name,ai_series_number,ai_reading_age,ai_summary,ai_seo_title,ai_meta_description,ai_slug,ai_confidence,ai_flags,ai_model,ai_completed_at,admin_title,admin_author,admin_category,admin_summary,admin_price_aed,admin_condition_grade,admin_approved_by,admin_approved_at,published_title,published_subtitle,published_author,published_category,published_format,published_language,published_isbn_13,published_isbn_10,published_summary,published_slug,published_cover_url,published_price_aed,published_condition_grade,published_at,sold_at,sold_by,sold_channel,admin_isbn,ai_categories,admin_categories,published_categories,held_until,held_order_id,shelf_location,worker_list_price_aed,worker_format,keep_in_store_override,lookup_format,lookup_list_price_aed,lookup_ratings_count,lookup_want_to_read,suggested_price_aed,suggested_reason,keep_in_store,popular,popular_reason,admin_popular,published_popular,admin_removed_reason,ai_popular,ai_popular_reason';

const STATUSES = ['processing', 'pending', 'published', 'held', 'sold', 'archived'] as const;

function db() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Supabase not configured');
  return createClient(url, key, {
    global: { fetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }) },
  });
}

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

export async function GET(request: NextRequest) {
  noStore();
  if (!verifyAdmin(request)) return json({ error: 'Unauthorized' }, 401);

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0] || 'unknown';
  if (!rateLimit(`admin-books-${ip}`, 120, 60_000).allowed) return json({ error: 'Too many requests' }, 429);

  await releaseExpiredBookHolds();
  const status = request.nextUrl.searchParams.get('status') ?? 'pending';
  if (!STATUSES.includes(status as (typeof STATUSES)[number])) return json({ error: 'Bad status' }, 400);
  const q = (request.nextUrl.searchParams.get('q') ?? '').replace(/[,()*%\\]/g, ' ').trim().slice(0, 60);

  // Paged (scale spec): 50 per page, and no heavy JSON blobs (lookup_raw,
  // stored schema) — the list never loads every book at once.
  const page = Math.max(0, Math.min(1000, Number(request.nextUrl.searchParams.get('page')) || 0));
  let query = db()
    .from('book_items')
    .select(ADMIN_LIST_COLUMNS)
    .eq('status', status)
    .order(status === 'published' ? 'published_at' : 'created_at', { ascending: status === 'pending' })
    .order('id', { ascending: true })
    .range(page * ADMIN_PAGE_SIZE, page * ADMIN_PAGE_SIZE + ADMIN_PAGE_SIZE); // one extra row = hasMore
  if (q) {
    query = query.or(
      `published_title.ilike.%${q}%,published_slug.ilike.%${q}%,ai_title.ilike.%${q}%,published_author.ilike.%${q}%,worker_isbn.ilike.%${q}%,published_isbn_13.ilike.%${q}%,shelf_location.ilike.%${q}%`
    );
  }
  const { data, error } = await query;
  if (error) return json({ error: error.message }, 500);
  const rows = data ?? [];

  const counts: Record<string, number> = {};
  await Promise.all(
    STATUSES.map(async (s) => {
      const { count } = await db().from('book_items').select('id', { count: 'exact', head: true }).eq('status', s);
      counts[s] = count ?? 0;
    })
  );

  return json({ items: rows.slice(0, ADMIN_PAGE_SIZE), hasMore: rows.length > ADMIN_PAGE_SIZE, page, counts });
}

interface Edits {
  title?: string | null;
  author?: string | null;
  categories?: string[] | null;
  isbn?: string | null;
  summary?: string | null;
  price_aed?: number | null;
  condition_grade?: string | null;
  shelf_location?: string | null;
  popular?: boolean | null;
}

function cleanEdits(e: Edits | undefined): Record<string, unknown> | { error: string } {
  if (!e) return {};
  const out: Record<string, unknown> = {};
  const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
  if ('title' in e) out.admin_title = text(e.title, 300);
  if ('author' in e) out.admin_author = text(e.author, 300);
  if ('summary' in e) out.admin_summary = text(e.summary, 3000);
  if ('categories' in e) {
    const cats = cleanBookCategories(e.categories);
    if (e.categories && e.categories.length && !cats.length) return { error: 'Unknown category' };
    out.admin_categories = cats.length ? cats : null;
    out.admin_category = cats[0] ?? null;
  }
  if ('isbn' in e) {
    const n = normalizeIsbn(e.isbn ?? '');
    if (n && !isValidIsbn(n)) return { error: 'That is not a valid ISBN — check the digits.' };
    out.admin_isbn = n || null;
  }
  if ('price_aed' in e) {
    if (e.price_aed !== null && (!Number.isInteger(e.price_aed) || (e.price_aed as number) < 1)) {
      return { error: 'Price must be a whole number of AED' };
    }
    out.admin_price_aed = e.price_aed;
  }
  if ('popular' in e) out.admin_popular = typeof e.popular === 'boolean' ? e.popular : null;
  if ('shelf_location' in e) out.shelf_location = cleanShelfLocation(e.shelf_location);
  if ('condition_grade' in e) {
    if (e.condition_grade && !BOOK_GRADES.includes(e.condition_grade as BookGrade)) return { error: 'Bad condition' };
    out.admin_condition_grade = e.condition_grade || null;
  }
  return out;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function buildPublish(row: any, adminName: string): Record<string, unknown> | { error: string } {
  const title = row.admin_title ?? row.ai_title ?? row.lookup_title;
  if (!title) return { error: 'Title is missing — type one before approving.' };
  const author = row.admin_author ?? row.ai_author ?? (row.lookup_authors?.length ? row.lookup_authors.join(', ') : null);
  // Launch rule (2026-12-13): no book goes live without a title AND author.
  if (!author) return { error: 'Author is missing — type it in before approving.' };
  const categories: string[] =
    (row.admin_categories?.length ? row.admin_categories : null) ??
    (row.ai_categories?.length ? row.ai_categories : null) ??
    [row.admin_category ?? row.ai_category ?? 'Other'];
  const category = categories[0];
  const summary = row.admin_summary ?? row.ai_summary ?? null;
  if (!summary) return { error: 'Summary is missing — type one or hit Regenerate.' };
  const price = row.admin_price_aed ?? row.worker_price_aed;
  const isbnInput: string | null = row.admin_isbn ?? row.worker_isbn ?? null;
  const grade = row.admin_condition_grade ?? row.worker_condition_grade;

  // If an admin changed title/author, the AI's SEO title no longer matches.
  const titleChanged = row.admin_title || row.admin_author;
  const seoTitle = !titleChanged && row.ai_seo_title
    ? row.ai_seo_title
    : `${title}${author ? ` by ${author}` : ''} — Used Book | Bufaisal Books`.slice(0, 70);
  const meta = !titleChanged && row.ai_meta_description
    ? row.ai_meta_description
    : `Used copy of ${title}${author ? ` by ${author}` : ''} for ${price} AED. ${grade} condition. Delivery across the UAE from Ajman.`.slice(0, 160);

  return {
    status: 'published',
    published_title: title,
    published_subtitle: row.ai_subtitle ?? row.lookup_subtitle ?? null,
    published_author: author,
    published_category: category,
    published_categories: categories,
    published_format: row.ai_format ?? null,
    published_language: row.ai_language ?? null,
    published_publisher: row.lookup_publisher ?? null,
    published_published_date: row.lookup_published_date ?? null,
    published_page_count: row.lookup_page_count ?? null,
    // The barcode on the physical copy (worker scan / admin fix) wins over
    // whatever edition the lookup matched.
    published_isbn_13: isbnInput?.length === 13 ? isbnInput : (isbnInput?.length === 10 ? isbn10to13(isbnInput) : row.lookup_isbn_13 ?? null),
    published_isbn_10: isbnInput?.length === 10 ? isbnInput : (isbnInput?.length === 13 ? null : row.lookup_isbn_10 ?? null),
    published_series_name: row.ai_series_name ?? null,
    published_series_number: row.ai_series_number ?? null,
    published_reading_age: row.ai_reading_age ?? null,
    published_summary: summary,
    published_seo_title: seoTitle,
    published_meta_description: meta,
    // Keep the URL stable on re-approval so shared links never break.
    published_slug: row.published_slug ?? buildBookSlug(title, author, row.id),
    published_cover_url: row.worker_photo_front_url,
    published_price_aed: price,
    published_condition_grade: grade,
    published_popular: row.admin_popular ?? row.popular ?? false,
    published_at: row.published_at ?? new Date().toISOString(),
    admin_approved_by: adminName,
    admin_approved_at: new Date().toISOString(),
    sold_at: null,
    sold_channel: null,
    sold_by: null,
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export async function POST(request: NextRequest) {
  noStore();
  const admin = verifyAdmin(request);
  if (!admin) return json({ error: 'Unauthorized' }, 401);

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0] || 'unknown';
  if (!rateLimit(`admin-books-write-${ip}`, 120, 60_000).allowed) return json({ error: 'Too many requests' }, 429);

  const body = (await request.json().catch(() => null)) as { action?: string; id?: string; edits?: Edits; after?: string | null } | null;
  if (body?.action === 'approve_all') return approveAll(admin, typeof body.after === 'string' ? body.after : null);
  if (body?.action === 'recheck') return recheckBooks(admin, typeof body.after === 'string' ? body.after : null);
  if (!body?.action || typeof body.id !== 'string') return json({ error: 'Bad request' }, 400);

  const client = db();
  const { data: row, error } = await client.from('book_items').select('*').eq('id', body.id).maybeSingle();
  if (error || !row) return json({ error: 'Not found' }, 404);

  const edits = cleanEdits(body.edits);
  if ('error' in edits) return json({ error: edits.error }, 400);

  let update: Record<string, unknown> | null = null;
  let auditAction = body.action;

  switch (body.action) {
    case 'save':
      if (row.status !== 'pending' && row.status !== 'published') return json({ error: 'Cannot edit this book' }, 409);
      update = edits;
      auditAction = 'admin_edited';
      break;
    case 'approve': {
      if (row.status !== 'pending' && row.status !== 'published') return json({ error: 'Only pending books can be approved' }, 409);
      const merged = { ...row, ...edits };
      const pub = buildPublish(merged, admin);
      if ('error' in pub) return json({ error: pub.error }, 400);
      update = { ...edits, ...pub };
      auditAction = 'admin_approved';
      break;
    }
    case 'reject':
      if (row.status !== 'pending') return json({ error: 'Only pending books can be rejected' }, 409);
      update = { status: 'archived' };
      auditAction = 'admin_rejected';
      break;
    case 'save_isbn': {
      // Admin fixes a misread ISBN → save it and re-run lookup + AI.
      if (row.status !== 'pending') return json({ error: 'Only pending books can be re-looked-up' }, 409);
      if (!('admin_isbn' in edits) || !edits.admin_isbn) return json({ error: 'Type the ISBN first.' }, 400);
      const { error: e1 } = await client.from('book_items').update({ admin_isbn: edits.admin_isbn }).eq('id', row.id);
      if (e1) return json({ error: e1.message }, 500);
      kickoffBookGeneration(row.id, { force: true });
      await writeBookAudit({ bookId: row.id, action: 'admin_isbn_fixed', actorType: 'admin', actorId: admin, after: { admin_isbn: edits.admin_isbn } });
      return json({ success: true, regenerating: true });
    }
    case 'regenerate':
      if (row.status !== 'pending') return json({ error: 'Only pending books can be regenerated' }, 409);
      kickoffBookGeneration(row.id, { force: true });
      await writeBookAudit({ bookId: row.id, action: 'admin_regenerate_triggered', actorType: 'admin', actorId: admin });
      return json({ success: true });
    case 'mark_sold_online':
    case 'mark_sold_shop':
      if (row.status !== 'published') return json({ error: 'Only live books can be marked sold' }, 409);
      update = {
        status: 'sold',
        sold_at: new Date().toISOString(),
        sold_by: admin,
        sold_channel: body.action === 'mark_sold_online' ? 'online' : 'shop',
      };
      auditAction = 'sold';
      break;
    case 'set_popular':
      // Admin on/off switch for the Popular flag. Live books update at once.
      if (!('admin_popular' in edits)) return json({ error: 'Missing popular value' }, 400);
      update = { admin_popular: edits.admin_popular };
      if (row.status === 'published' || row.status === 'held') update.published_popular = edits.admin_popular ?? row.popular ?? false;
      auditAction = 'admin_popular_changed';
      break;
    case 'set_location':
      // Any status — a copy can be moved to another shelf at any time.
      if (!('shelf_location' in edits)) return json({ error: 'Type the shelf or box number' }, 400);
      update = { shelf_location: edits.shelf_location };
      auditAction = 'admin_location_changed';
      break;
    case 'unpublish':
      if (row.status !== 'published') return json({ error: 'Only live books can be removed' }, 409);
      update = { status: 'archived' };
      auditAction = 'admin_unpublished';
      break;
    case 'relist':
      if (row.status !== 'sold' && row.status !== 'archived') return json({ error: 'Nothing to relist' }, 409);
      if (!row.published_slug) return json({ error: 'Never approved — it has no listing to relist' }, 409);
      update = { status: 'published', sold_at: null, sold_by: null, sold_channel: null };
      auditAction = 'admin_relisted';
      break;
    default:
      return json({ error: 'Unknown action' }, 400);
  }

  const { data: after, error: upErr } = await client
    .from('book_items')
    .update(update)
    .eq('id', row.id)
    .select('*')
    .single();
  if (upErr) return json({ error: upErr.message }, 500);

  await writeBookAudit({
    bookId: row.id,
    action: auditAction,
    actorType: 'admin',
    actorId: admin,
    before: { status: row.status },
    after: update,
  });

  return json({ success: true, item: after });
}

/**
 * Approve every pending book that the AI is happy with: has a title + a
 * summary and NO warning flags (ISBN unreadable, lookup mismatch, …).
 * Flagged books stay in Pending for a one-by-one look. Added 2026-12-12.
 */
// ── Re-check books (2026-12-13) ──
// Re-runs the ISBN lookup (cached), the cover title fix and the AI popularity
// check on existing books, then recomputes the SUGGESTED price + popularity.
// NEVER changes a set price (worker/admin/published price) — it only reports
// books whose suggestion is now higher than their price. Batches of 8 (AI
// calls); the client loops with `after` like Approve all. Sold/removed books
// are skipped.
const RECHECK_BATCH = 8;

async function recheckBooks(admin: string, after: string | null) {
  const client = db();
  let sel = client
    .from('book_items')
    .select('*')
    .in('status', ['pending', 'published', 'held'])
    .order('id', { ascending: true })
    .limit(RECHECK_BATCH);
  if (after && /^[0-9a-f-]{36}$/i.test(after)) sel = sel.gt('id', after);
  const { data: rows, error } = await sel;
  if (error) return json({ error: error.message }, 500);
  const settings = await getBookSettings();

  const higher: Array<{ id: string; title: string | null; status: string; price: number; suggested: number; reason: string }> = [];
  let updated = 0;
  await Promise.all(
    (rows ?? []).map(async (row) => {
      const isbn = row.admin_isbn ?? row.worker_isbn ?? null;
      const lookup = isbn ? await lookupIsbnCached(isbn) : null;
      const update: Record<string, unknown> = {};
      if (lookup) {
        Object.assign(update, {
          lookup_source: lookup.source,
          lookup_title: lookup.title,
          lookup_subtitle: lookup.subtitle,
          lookup_authors: lookup.authors,
          lookup_publisher: lookup.publisher,
          lookup_published_date: lookup.publishedDate,
          lookup_page_count: lookup.pageCount,
          lookup_language: lookup.language,
          lookup_categories: lookup.categories,
          lookup_format: lookup.format,
          lookup_list_price_aed: lookup.listPriceAed,
          lookup_ratings_count: lookup.googleRatings,
          lookup_want_to_read: lookup.wantToRead,
        });
      }
      // Title / author from the cover when nothing else has them. Only the
      // ai_* columns — never admin_* or published_* text.
      const hasTitle = row.admin_title ?? row.ai_title ?? lookup?.title;
      const hasAuthor = row.admin_author ?? row.ai_author ?? lookup?.authors?.[0];
      if ((!hasTitle || !hasAuthor) && row.worker_photo_front_url) {
        const cover = await readTitleFromCover(row.worker_photo_front_url);
        if (cover) {
          if (!row.ai_title && cover.title) update.ai_title = cover.title;
          if (!row.ai_author && cover.author) update.ai_author = cover.author;
          if (cover.title || cover.author) {
            update.ai_flags = Array.from(new Set([...(row.ai_flags ?? []), 'title_from_cover']));
          }
        }
      }
      const title = row.admin_title ?? (update.ai_title as string | undefined) ?? row.ai_title ?? lookup?.title ?? null;
      const author = row.admin_author ?? (update.ai_author as string | undefined) ?? row.ai_author ?? lookup?.authors?.[0] ?? null;
      const wk = await widelyKnownCached(isbn, title, author);
      if (wk) {
        update.ai_popular = wk.widelyKnown;
        update.ai_popular_reason = wk.reason;
      }
      const sug = suggestBookPrice(factsFromBookRow({ ...row, ...update }), settings.pricing);
      Object.assign(update, {
        suggested_price_aed: sug.price,
        suggested_reason: sug.reason,
        keep_in_store: sug.keepInStore,
        popular: sug.popular,
        popular_reason: sug.popular ? sug.popularReason : null,
      });
      // The live badge follows the new popularity (admin's own toggle wins).
      if (row.status === 'published' || row.status === 'held') {
        update.published_popular = row.admin_popular ?? sug.popular;
      }
      const { error: upErr } = await client.from('book_items').update(update).eq('id', row.id);
      if (upErr) {
        console.error(`[books/recheck] ${row.id}:`, upErr.message);
        return;
      }
      updated++;
      const price: number = row.status === 'pending' ? row.admin_price_aed ?? row.worker_price_aed : row.published_price_aed ?? row.worker_price_aed;
      if (sug.price !== null && sug.price > price) {
        higher.push({ id: row.id, title, status: row.status, price, suggested: sug.price, reason: sug.reason });
      }
    })
  );
  if (updated) console.log(`[books/recheck] ${admin} re-checked ${updated} book(s)`);
  const last = rows?.[rows.length - 1]?.id ?? null;
  return json({ success: true, checked: rows?.length ?? 0, updated, higher, next: (rows?.length ?? 0) === RECHECK_BATCH ? last : null });
}

// Batches of 40 (scale spec): the client calls again with `after` = the
// last id it saw until `next` comes back null, so no single request can run
// into the serverless time limit however many books are pending.
const APPROVE_BATCH = 40;

async function approveAll(admin: string, after: string | null) {
  const client = db();
  let sel = client.from('book_items').select('*').eq('status', 'pending').order('id', { ascending: true }).limit(APPROVE_BATCH);
  if (after && /^[0-9a-f-]{36}$/i.test(after)) sel = sel.gt('id', after);
  const { data: rows, error } = await sel;
  if (error) return json({ error: error.message }, 500);

  const settings = await getBookSettings();
  let approved = 0;
  let skipped = 0;
  for (const row of rows ?? []) {
    const flags: string[] = row.ai_flags ?? [];
    // Launch spec: anything needing an admin's eye stays for one-by-one
    // review — AI flags, keep-in-store, or a price over a cap (> AED 40,
    // children's > 15, > 50% of new price).
    const facts = factsFromBookRow(row);
    const price = row.admin_price_aed ?? row.worker_price_aed;
    const overCap = priceNeedsApproval(price, { ...facts, kind: detectKind(facts) }, settings.pricing).length > 0;
    if (flags.length > 0 || row.keep_in_store || overCap) {
      skipped++;
      continue;
    }
    const pub = buildPublish(row, admin);
    if ('error' in pub) {
      skipped++;
      continue;
    }
    const { error: upErr } = await client.from('book_items').update(pub).eq('id', row.id).eq('status', 'pending');
    if (upErr) {
      skipped++;
      continue;
    }
    approved++;
    await writeBookAudit({ bookId: row.id, action: 'admin_approved', actorType: 'admin', actorId: admin, metadata: { via: 'approve_all' } });
  }
  const last = rows?.[rows.length - 1]?.id ?? null;
  return json({ success: true, approved, skipped, next: (rows?.length ?? 0) === APPROVE_BATCH ? last : null });
}
