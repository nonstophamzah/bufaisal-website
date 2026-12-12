// Server-only helpers for the books pipeline. NEVER import in client code.

import { waitUntil } from '@vercel/functions';
import { supabaseAdmin } from '@/lib/supabase-admin';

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
    await supabaseAdmin.from('book_audit_log').insert({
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
  const { data, error } = await supabaseAdmin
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
    const { error } = await supabaseAdmin.rpc('release_expired_book_holds');
    if (error) console.error('[books] release holds failed:', error.message);
  } catch (err) {
    console.error('[books] release holds threw:', err);
  }
}
