// Server-only helpers for the books pipeline. NEVER import in client code.

import { waitUntil } from '@vercel/functions';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  DEFAULT_DELIVERY_SETTINGS,
  DEFAULT_PRICING_SETTINGS,
  type DeliverySettings,
  type PricingSettings,
} from '@/lib/book-pricing';

// Every books read/write goes through these NO-STORE clients.
// Next's data cache otherwise serves stale PostgREST responses from server
// components even with dynamic='force-dynamic' (same trap as PR #34 on
// /api/admin/pending). That staleness is what made held/sold books stay on
// /books, the category counts lag, and new books miss "All" (2026-12-12).
const noStoreFetch: typeof fetch = (input, init) =>
  fetch(input, { ...init, cache: 'no-store' as RequestCache });

/** Service-role client, uncached. Server only. */
export function booksDb(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Missing SUPABASE_SERVICE_ROLE_KEY or NEXT_PUBLIC_SUPABASE_URL');
  return createClient(url, key, { auth: { persistSession: false }, global: { fetch: noStoreFetch } });
}

/** Anon client (RLS: published books only), uncached. Null if env missing. */
export function booksPublicDb(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return url && key ? createClient(url, key, { auth: { persistSession: false }, global: { fetch: noStoreFetch } }) : null;
}

/** Write one row to book_audit_log. Best-effort: never throws. */
export async function writeBookAudit(entry: {
  bookId: string;
  action: string;
  actorType: 'worker' | 'ai' | 'admin' | 'system';
  actorId?: string | null;
  before?: unknown;
  after?: unknown;
  metadata?: unknown;
}): Promise<void> {
  try {
    await booksDb().from('book_audit_log').insert({
      book_id: entry.bookId,
      action: entry.action,
      actor_type: entry.actorType,
      actor_id: entry.actorId ?? null,
      before_state: entry.before ?? null,
      after_state: entry.after ?? null,
      metadata: entry.metadata ?? null,
    });
  } catch (err) {
    console.error('[books] audit write failed:', err);
  }
}

/**
 * Run the lookup + AI job for one book after the response is sent
 * (waitUntil keeps the function alive up to the route's maxDuration).
 * In-process on purpose: an HTTP hop to NEXT_PUBLIC_BASE_URL would hit
 * production from a preview deploy. If it dies, rescueStuckBooks() moves
 * the row to 'pending' with a flag so an admin can hit Regenerate.
 */
export function kickoffBookGeneration(bookId: string, opts: { force?: boolean } = {}): void {
  waitUntil(
    import('@/lib/book-generate')
      .then(({ generateBook }) => generateBook(bookId, opts))
      .then((r) => {
        if (r.status >= 400) console.error(`[books] generate ${bookId}: ${r.status}`, r.body);
      })
      .catch((err) => console.error(`[books] generate failed for ${bookId}:`, err))
  );
}

const STUCK_AFTER_MS = 10 * 60 * 1000;

/** Any book stuck in 'processing' > 10 min → 'pending' + flag. */
export async function rescueStuckBooks(): Promise<number> {
  const cutoff = new Date(Date.now() - STUCK_AFTER_MS).toISOString();
  const { data, error } = await booksDb()
    .from('book_items')
    .update({ status: 'pending', ai_flags: ['ai_stuck_in_processing'] })
    .eq('status', 'processing')
    .lt('created_at', cutoff)
    .select('id');
  if (error) {
    console.error('[books] rescue failed:', error.message);
    return 0;
  }
  for (const row of data ?? []) {
    void writeBookAudit({ bookId: row.id, action: 'cleanup_stuck_processing', actorType: 'system' });
  }
  return data?.length ?? 0;
}

/**
 * Put books from expired 12-hour holds back on sale (migration 027).
 * Cheap; called by the public /books pages, the admin API and every new
 * order instead of a cron. Never throws — a failure just means holds are
 * released on the next call.
 */
export async function releaseExpiredBookHolds(): Promise<void> {
  try {
    const { error } = await booksDb().rpc('release_expired_book_holds');
    if (error) console.error('[books] release holds failed:', error.message);
  } catch (err) {
    console.error('[books] release holds threw:', err);
  }
}

// ── Admin-editable settings (book_settings, migration 029) ──


export interface BookSettings {
  delivery: DeliverySettings;
  pricing: PricingSettings;
}

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback);

/** Parse raw rows → settings, filling every gap with the launch defaults. */
export function parseBookSettings(rows: Array<{ key: string; value: unknown }>): BookSettings {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const get = (k: string): any => rows.find((r) => r.key === k)?.value ?? {};
  const d = get('delivery');
  const p = get('pricing');
  const pop = get('popular');
  /* eslint-enable @typescript-eslint/no-explicit-any */
  const fees: Record<string, number> = { ...DEFAULT_DELIVERY_SETTINGS.fees };
  if (d.fees && typeof d.fees === 'object') {
    for (const [k, v] of Object.entries(d.fees)) if (typeof v === 'number' && v >= 0) fees[k] = v;
  }
  return {
    delivery: { fees, freeThreshold: num(d.free_threshold, DEFAULT_DELIVERY_SETTINGS.freeThreshold) },
    pricing: {
      maxWithoutApproval: num(p.max_without_approval, DEFAULT_PRICING_SETTINGS.maxWithoutApproval),
      popular: {
        enabled: pop.enabled === true,
        minGoogleRatings: num(pop.min_google_ratings, DEFAULT_PRICING_SETTINGS.popular.minGoogleRatings),
        minWantToRead: num(pop.min_want_to_read, DEFAULT_PRICING_SETTINGS.popular.minWantToRead),
      },
    },
  };
}

/** Current settings. Falls back to the launch defaults if the table is missing or unreadable. */
export async function getBookSettings(): Promise<BookSettings> {
  try {
    const { data, error } = await booksDb().from('book_settings').select('key, value');
    if (error) throw error;
    return parseBookSettings(data ?? []);
  } catch (err) {
    console.error('[books] settings read failed, using defaults:', err);
    return parseBookSettings([]);
  }
}
