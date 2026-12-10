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
 * Fire the background lookup + AI job for one book, without blocking the
 * response (same waitUntil pattern as /api/team/items). If this never runs,
 * rescueStuckBooks() moves the row to 'pending' with a flag so an admin
 * can still review it and hit Regenerate.
 */
export function kickoffBookGeneration(bookId: string, opts: { force?: boolean } = {}): boolean {
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL;
  const secret = process.env.INTERNAL_API_SECRET;
  if (!baseUrl || !secret) {
    console.error(
      `[books] cannot kick off AI: NEXT_PUBLIC_BASE_URL=${!!baseUrl} INTERNAL_API_SECRET=${!!secret}`
    );
    return false;
  }
  waitUntil(
    fetch(`${baseUrl}/api/books/${bookId}/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secret}` },
      body: JSON.stringify({ force: !!opts.force }),
    })
      .then(async (res) => {
        if (!res.ok) {
          const body = await res.text().catch(() => '');
          console.error(`[books] generate non-OK for ${bookId}: ${res.status} ${body.slice(0, 200)}`);
        }
      })
      .catch((err) => console.error(`[books] generate kickoff failed for ${bookId}:`, err))
  );
  return true;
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
