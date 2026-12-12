// Books worker submit endpoint — used by /team/books.
//
// Same auth and shape as /api/team/items (shop session token, worker name,
// BF1–BF5), but writes to book_items. Furniture's /api/team/items is not
// touched.
//
// POST { action: 'insert_book', book: {...} }  → row in status='processing',
//      background ISBN lookup + AI kicked off via waitUntil.
// GET  ?worker=<name>                         → books this worker uploaded today.

import { NextRequest, NextResponse } from 'next/server';
import { waitUntil } from '@vercel/functions';
import { booksDb } from '@/lib/books-server';
import { rateLimit } from '@/lib/rate-limit';
import { verifyOrigin } from '@/lib/verify-origin';
import { verifyShopSessionToken } from '@/lib/shop-session';
import { BOOK_GRADES, isValidIsbn, normalizeIsbn, type BookGrade, cleanShelfLocation } from '@/lib/books';
import { kickoffBookGeneration, rescueStuckBooks, writeBookAudit } from '@/lib/books-server';

export const dynamic = 'force-dynamic';
// Background lookup + AI runs inside this function via waitUntil().
export const maxDuration = 120;

function shopFromRequest(request: NextRequest): string | null {
  const auth = request.headers.get('authorization');
  const token = auth?.startsWith('Bearer ') ? auth.slice(7) : null;
  return token ? verifyShopSessionToken(token) : null;
}

function isHttpsUrl(v: unknown): v is string {
  return typeof v === 'string' && v.startsWith('https://') && v.length < 2048;
}

export async function GET(request: NextRequest) {
  if (!verifyOrigin(request) || !shopFromRequest(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const worker = request.nextUrl.searchParams.get('worker')?.trim();
  if (!worker) return NextResponse.json({ today: 0 });

  // "Today" in Dubai time (UTC+4, no DST).
  const dubaiNow = new Date(Date.now() + 4 * 3600_000);
  const startUtc = new Date(
    Date.UTC(dubaiNow.getUTCFullYear(), dubaiNow.getUTCMonth(), dubaiNow.getUTCDate()) - 4 * 3600_000
  ).toISOString();

  const { count } = await booksDb()
    .from('book_items')
    .select('id', { count: 'exact', head: true })
    .eq('worker_id', worker)
    .gte('created_at', startUtc);
  return NextResponse.json({ today: count ?? 0 });
}

export async function POST(request: NextRequest) {
  if (!verifyOrigin(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const tokenShop = shopFromRequest(request);
  if (!tokenShop) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0] || 'unknown';
  const { allowed } = rateLimit(`team-books-${ip}`, 60, 60_000);
  if (!allowed) return NextResponse.json({ error: 'Too many requests' }, { status: 429 });

  const body = (await request.json().catch(() => null)) as
    | { action?: string; book?: Record<string, unknown> }
    | null;
  if (!body || body.action !== 'insert_book' || !body.book) {
    return NextResponse.json({ error: 'Bad request' }, { status: 400 });
  }
  const b = body.book;

  const workerId = typeof b.worker_id === 'string' ? b.worker_id.trim().slice(0, 80) : '';
  if (!workerId) return NextResponse.json({ error: 'Missing worker name' }, { status: 400 });

  const shopId = typeof b.worker_shop_id === 'string' ? b.worker_shop_id.trim() : '';
  if (!/^BF[1-5]$/.test(shopId)) {
    return NextResponse.json({ error: 'worker_shop_id must be BF1–BF5' }, { status: 400 });
  }

  const grade = b.worker_condition_grade;
  if (typeof grade !== 'string' || !BOOK_GRADES.includes(grade as BookGrade)) {
    return NextResponse.json({ error: 'Pick a condition' }, { status: 400 });
  }

  const price = Number(b.worker_price_aed);
  if (!Number.isInteger(price) || price < 1 || price > 100000) {
    return NextResponse.json({ error: 'Price must be a whole number of AED' }, { status: 400 });
  }

  if (!isHttpsUrl(b.worker_photo_front_url) || !isHttpsUrl(b.worker_photo_back_url)) {
    return NextResponse.json({ error: 'Front and back photos are required' }, { status: 400 });
  }
  const photo3 = isHttpsUrl(b.worker_photo_3_url) ? b.worker_photo_3_url : null;

  // ISBN is optional (some books have none). Store it only if it is valid;
  // otherwise the AI reads it off the back-cover photo.
  const isbnRaw = normalizeIsbn(typeof b.worker_isbn === 'string' ? b.worker_isbn : '');
  const isbn = isValidIsbn(isbnRaw) ? isbnRaw : null;

  // "Price on sticker / new price" — required for New / sealed.
  const listRaw = Number(b.worker_list_price_aed);
  const listPrice = Number.isInteger(listRaw) && listRaw > 0 && listRaw <= 100000 ? listRaw : null;
  if (grade === 'New' && !listPrice) {
    return NextResponse.json({ error: 'Enter the price on the sticker for a New / sealed book' }, { status: 400 });
  }
  const format = b.worker_format === 'Paperback' || b.worker_format === 'Hardcover' ? b.worker_format : null;

  const shelf = cleanShelfLocation(b.shelf_location);
  if (!shelf) return NextResponse.json({ error: 'Enter the shelf or box number' }, { status: 400 });

  const note = typeof b.worker_note === 'string' && b.worker_note.trim() ? b.worker_note.trim().slice(0, 500) : null;

  const { data: inserted, error } = await booksDb()
    .from('book_items')
    .insert({
      status: 'processing',
      worker_id: workerId,
      worker_shop_id: shopId,
      worker_isbn: isbn,
      worker_condition_grade: grade,
      worker_price_aed: price,
      worker_note: note,
      shelf_location: shelf,
      worker_list_price_aed: listPrice,
      worker_format: format,
      keep_in_store_override: b.keep_in_store_override === true,
      worker_photo_front_url: b.worker_photo_front_url,
      worker_photo_back_url: b.worker_photo_back_url,
      worker_photo_3_url: photo3,
    })
    .select('id')
    .single();

  if (error || !inserted) {
    return NextResponse.json({ error: error?.message ?? 'Insert failed' }, { status: 500 });
  }

  void writeBookAudit({
    bookId: inserted.id,
    action: 'submitted',
    actorType: 'worker',
    actorId: workerId,
    metadata: { shop: tokenShop, isbn },
  });

  waitUntil(rescueStuckBooks().catch((err) => console.error('[team/books] rescue failed:', err)));
  kickoffBookGeneration(inserted.id);

  return NextResponse.json({ success: true, id: inserted.id });
}
