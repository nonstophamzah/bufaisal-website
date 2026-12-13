// Instant ISBN preview for /team/books (2026-12-12).
//
// Called right after the back-cover photo uploads: reads the ISBN off the
// photo (Haiku) and looks the book up, so the worker SEES the number and
// the title before saving and can fix a misread on the spot. The saved
// worker_isbn then lets the background job skip its own photo read.

import { NextRequest, NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { rateLimit } from '@/lib/rate-limit';
import { verifyOrigin } from '@/lib/verify-origin';
import { verifyShopSessionToken } from '@/lib/shop-session';
import { readIsbnFromPhoto } from '@/lib/book-generate';
import { getBookSettings, lookupIsbnCached } from '@/lib/books-server';
import { widelyKnownCached } from '@/lib/book-ai';
import { isValidIsbn, normalizeIsbn } from '@/lib/books';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function POST(request: NextRequest) {
  if (!verifyOrigin(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const auth = request.headers.get('authorization');
  const token = auth?.startsWith('Bearer ') ? auth.slice(7) : null;
  if (!token || !verifyShopSessionToken(token)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0] || 'unknown';
  if (!rateLimit(`team-books-isbn-${ip}`, 120, 60_000).allowed) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
  }

  const body = (await request.json().catch(() => null)) as { photo_url?: unknown; isbn?: unknown } | null;

  // Two modes: read from photo, or just look up a typed/scanned ISBN.
  let isbn = normalizeIsbn(typeof body?.isbn === 'string' ? body.isbn : '');
  if (!isValidIsbn(isbn)) {
    const url = body?.photo_url;
    if (typeof url !== 'string' || !url.startsWith('https://res.cloudinary.com/')) {
      return NextResponse.json({ error: 'Bad request' }, { status: 400 });
    }
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key) return NextResponse.json({ isbn: null });
    isbn = (await readIsbnFromPhoto(new Anthropic({ apiKey: key, timeout: 20_000, maxRetries: 0 }), url)) ?? '';
  }
  if (!isbn) return NextResponse.json({ isbn: null });

  const [found, settings] = await Promise.all([lookupIsbnCached(isbn), getBookSettings()]);
  // AI "widely known" verdict (cached per ISBN) so the Popular banner can show on the upload screen.
  const wk = found?.title ? await widelyKnownCached(isbn, found.title, found.authors?.[0] ?? null) : null;
  return NextResponse.json({
    isbn,
    title: found?.title ?? null,
    author: found?.authors?.join(', ') || null,
    // Pricing facts — the phone runs suggestBookPrice() on these as the
    // worker changes condition / format / sticker price.
    facts: found
      ? {
          format: found.format,
          lookupCategories: found.categories,
          title: found.title,
          publisher: found.publisher,
          publishedDate: found.publishedDate,
          pageCount: found.pageCount,
          language: found.language,
          listPriceAed: found.listPriceAed,
          googleRatings: found.googleRatings,
          wantToRead: found.wantToRead,
          aiPopular: wk?.widelyKnown ?? null,
          aiPopularReason: wk?.reason ?? null,
        }
      : null,
    pricing: settings.pricing,
  });
}
