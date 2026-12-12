// Admin: Faisal Books settings (delivery fees, free-delivery threshold,
// max price without approval, popularity switch + thresholds) and the
// popularity log ("how many uploads get flagged" — launch spec §4).

import { NextRequest, NextResponse } from 'next/server';
import { unstable_noStore as noStore } from 'next/cache';
import { rateLimit } from '@/lib/rate-limit';
import { verifyAdmin } from '@/lib/verify-admin';
import { booksDb, getBookSettings } from '@/lib/books-server';
import { factsFromBookRow, suggestBookPrice } from '@/lib/book-pricing';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const NO_STORE = { 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0' };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: NO_STORE });

export async function GET(request: NextRequest) {
  noStore();
  if (!verifyAdmin(request)) return json({ error: 'Unauthorized' }, 401);
  const settings = await getBookSettings();

  // Popularity log over the most recent uploads that have lookup data.
  const { data: rows } = await booksDb()
    .from('book_items')
    .select('*')
    .or('lookup_ratings_count.not.is.null,lookup_want_to_read.not.is.null')
    .order('created_at', { ascending: false })
    .limit(200);
  const withData = rows ?? [];
  const onSettings = { ...settings.pricing, popular: { ...settings.pricing.popular, enabled: true } };
  const wouldFlag = withData.filter((r) => suggestBookPrice(factsFromBookRow(r), onSettings).wouldBePopular).length;
  const flagged = withData.filter((r) => r.popular).length;

  return json({ settings, stats: { uploadsWithData: withData.length, flagged, wouldFlagAtCurrentThresholds: wouldFlag } });
}

const nonNeg = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100000;

export async function POST(request: NextRequest) {
  noStore();
  const admin = verifyAdmin(request);
  if (!admin) return json({ error: 'Unauthorized' }, 401);
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0] || 'unknown';
  if (!rateLimit(`admin-books-settings-${ip}`, 30, 60_000).allowed) return json({ error: 'Too many requests' }, 429);

  const b = (await request.json().catch(() => null)) as {
    delivery?: { fees?: Record<string, unknown>; free_threshold?: unknown };
    pricing?: { max_without_approval?: unknown };
    popular?: { enabled?: unknown; min_google_ratings?: unknown; min_want_to_read?: unknown };
  } | null;
  if (!b) return json({ error: 'Bad request' }, 400);

  const rows: Array<{ key: string; value: unknown }> = [];
  if (b.delivery) {
    const fees: Record<string, number> = {};
    for (const [k, v] of Object.entries(b.delivery.fees ?? {})) {
      if (!nonNeg(v)) return json({ error: `Fee for ${k} must be a number of AED` }, 400);
      fees[k] = Math.round(v as number);
    }
    if (!nonNeg(b.delivery.free_threshold)) return json({ error: 'Free-delivery threshold must be a number' }, 400);
    rows.push({ key: 'delivery', value: { fees, free_threshold: Math.round(b.delivery.free_threshold as number) } });
  }
  if (b.pricing) {
    if (!nonNeg(b.pricing.max_without_approval) || (b.pricing.max_without_approval as number) < 10) {
      return json({ error: 'Max price without approval must be at least 10' }, 400);
    }
    rows.push({ key: 'pricing', value: { max_without_approval: Math.round(b.pricing.max_without_approval as number) } });
  }
  if (b.popular) {
    if (!nonNeg(b.popular.min_google_ratings) || !nonNeg(b.popular.min_want_to_read)) {
      return json({ error: 'Popularity thresholds must be numbers' }, 400);
    }
    rows.push({
      key: 'popular',
      value: {
        enabled: b.popular.enabled === true,
        min_google_ratings: Math.round(b.popular.min_google_ratings as number),
        min_want_to_read: Math.round(b.popular.min_want_to_read as number),
      },
    });
  }
  if (!rows.length) return json({ error: 'Nothing to save' }, 400);

  const now = new Date().toISOString();
  const { error } = await booksDb()
    .from('book_settings')
    .upsert(rows.map((r) => ({ ...r, updated_at: now, updated_by: admin })), { onConflict: 'key' });
  if (error) return json({ error: error.message }, 500);
  return json({ success: true, settings: await getBookSettings() });
}
