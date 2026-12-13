// Admin "Test an ISBN" tool. Runs the real lookup + pricing for up to 12
// ISBNs WITHOUT saving anything, and returns the raw popularity numbers
// (Google ratingsCount, Open Library want-to-read) so thresholds can be set
// from real data before the Popular flag is switched on.

import { NextRequest, NextResponse } from 'next/server';
import { unstable_noStore as noStore } from 'next/cache';
import { rateLimit } from '@/lib/rate-limit';
import { verifyAdmin } from '@/lib/verify-admin';
import { getBookSettings, lookupIsbnCached } from '@/lib/books-server';
import { widelyKnownCached } from '@/lib/book-ai';
import { normalizeFormat, suggestBookPrice, type BookFacts } from '@/lib/book-pricing';
import { isValidIsbn, normalizeIsbn } from '@/lib/books';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const CONDITIONS = ['New', 'Excellent', 'Good', 'Fair'];

export async function POST(request: NextRequest) {
  noStore();
  if (!verifyAdmin(request)) return json({ error: 'Unauthorized' }, 401);
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0] || 'unknown';
  if (!rateLimit(`admin-books-test-${ip}`, 20, 60_000).allowed) return json({ error: 'Too many requests' }, 429);

  const b = (await request.json().catch(() => null)) as { isbns?: unknown; condition?: unknown } | null;
  const isbns = Array.isArray(b?.isbns)
    ? Array.from(new Set(b!.isbns.map((x) => normalizeIsbn(typeof x === 'string' ? x : '')).filter(isValidIsbn))).slice(0, 12)
    : [];
  if (!isbns.length) return json({ error: 'Enter at least one valid ISBN' }, 400);
  const condition = CONDITIONS.includes(b?.condition as string) ? (b!.condition as string) : 'Good';

  const settings = await getBookSettings();
  const on = { ...settings.pricing, popular: { ...settings.pricing.popular, enabled: true } };

  const results = await Promise.all(
    isbns.map(async (isbn) => {
      const found = await lookupIsbnCached(isbn, { refresh: true }); // always live, refreshes the cache
      if (!found) return { isbn, found: false };
      const wk = await widelyKnownCached(isbn, found.title, found.authors?.[0] ?? null, { refresh: true });
      const facts: BookFacts = {
        condition,
        format: normalizeFormat(found.format),
        categories: [],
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
      };
      const now = suggestBookPrice(facts, settings.pricing);
      const ifOn = suggestBookPrice(facts, on);
      return {
        isbn,
        found: true,
        source: found.source,
        title: found.title,
        author: found.authors.join(', ') || null,
        format: found.format,
        publishedDate: found.publishedDate,
        pageCount: found.pageCount,
        language: found.language,
        subjects: found.categories.slice(0, 5),
        listPriceAed: found.listPriceAed,
        googleRatings: found.googleRatings,
        wantToRead: found.wantToRead,
        aiPopular: wk?.widelyKnown ?? null,
        aiPopularReason: wk?.reason ?? null,
        kind: now.kind,
        suggestedNow: now.price,
        reasonNow: now.reason,
        keepInStore: now.keepInStore,
        wouldBePopular: ifOn.wouldBePopular,
        popularReason: ifOn.popularReason,
        suggestedIfPopularOn: ifOn.price,
        reasonIfPopularOn: ifOn.reason,
      };
    })
  );
  return json({ condition, thresholds: settings.pricing.popular, results });
}
