// Book orders admin API — the Orders tab in /admin/books (2026-12-12).
//
// GET  ?status=pending|completed|cancelled|expired → orders + their books
// POST { action, id }
//   complete — order done: every held book in it → sold (online)
//   cancel   — order cancelled: books go back on sale
//   extend   — hold + BOOK_HOLD_HOURS more
//
// Same admin PIN session as /admin/books. Service-role only (customer
// names + phone numbers never reach the anon client).

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { unstable_noStore as noStore } from 'next/cache';
import { rateLimit } from '@/lib/rate-limit';
import { verifyAdmin } from '@/lib/verify-admin';
import { BOOK_HOLD_HOURS } from '@/lib/books';
import { releaseExpiredBookHolds, writeBookAudit } from '@/lib/books-server';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const NO_STORE = { 'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0' };
const STATUSES = ['pending', 'completed', 'cancelled', 'expired'] as const;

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
  if (!rateLimit(`admin-book-orders-${ip}`, 120, 60_000).allowed) return json({ error: 'Too many requests' }, 429);

  await releaseExpiredBookHolds();

  const status = request.nextUrl.searchParams.get('status') ?? 'pending';
  if (!STATUSES.includes(status as (typeof STATUSES)[number])) return json({ error: 'Bad status' }, 400);

  const client = db();
  const { data: orders, error } = await client
    .from('book_orders')
    .select('*, book_order_items(book_id, title, slug, price_aed, book_items(worker_photo_front_url, status, published_condition_grade, shelf_location))')
    .eq('status', status)
    .order('created_at', { ascending: status === 'pending' })
    .limit(200);
  if (error) return json({ error: error.message }, 500);

  const counts: Record<string, number> = {};
  await Promise.all(
    STATUSES.map(async (s) => {
      const { count } = await client.from('book_orders').select('id', { count: 'exact', head: true }).eq('status', s);
      counts[s] = count ?? 0;
    })
  );
  return json({ orders: orders ?? [], counts });
}

export async function POST(request: NextRequest) {
  noStore();
  const admin = verifyAdmin(request);
  if (!admin) return json({ error: 'Unauthorized' }, 401);
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0] || 'unknown';
  if (!rateLimit(`admin-book-orders-w-${ip}`, 60, 60_000).allowed) return json({ error: 'Too many requests' }, 429);

  const body = (await request.json().catch(() => null)) as { action?: string; id?: string } | null;
  if (!body?.action || typeof body.id !== 'string') return json({ error: 'Bad request' }, 400);

  await releaseExpiredBookHolds();
  const client = db();
  const { data: order, error } = await client.from('book_orders').select('*').eq('id', body.id).maybeSingle();
  if (error || !order) return json({ error: 'Order not found' }, 404);
  if (order.status !== 'pending') {
    return json({ error: `This order is already ${order.status}.` }, 409);
  }

  const now = new Date().toISOString();
  const bookIds = (
    (await client.from('book_order_items').select('book_id').eq('order_id', order.id)).data ?? []
  ).map((r: { book_id: string }) => r.book_id);

  switch (body.action) {
    case 'complete': {
      // Only books still held by THIS order become sold.
      const { error: e1 } = await client
        .from('book_items')
        .update({ status: 'sold', sold_at: now, sold_by: admin, sold_channel: 'online', held_until: null, held_order_id: null })
        .eq('held_order_id', order.id)
        .eq('status', 'held');
      if (e1) return json({ error: e1.message }, 500);
      await client.from('book_orders').update({ status: 'completed', closed_at: now, closed_by: admin, updated_at: now }).eq('id', order.id);
      break;
    }
    case 'cancel': {
      const { error: e1 } = await client
        .from('book_items')
        .update({ status: 'published', held_until: null, held_order_id: null })
        .eq('held_order_id', order.id)
        .eq('status', 'held');
      if (e1) return json({ error: e1.message }, 500);
      await client.from('book_orders').update({ status: 'cancelled', closed_at: now, closed_by: admin, updated_at: now }).eq('id', order.id);
      break;
    }
    case 'extend': {
      const base = Math.max(Date.now(), new Date(order.hold_expires_at).getTime());
      const until = new Date(base + BOOK_HOLD_HOURS * 3600_000).toISOString();
      await client.from('book_orders').update({ hold_expires_at: until, updated_at: now }).eq('id', order.id);
      await client.from('book_items').update({ held_until: until }).eq('held_order_id', order.id).eq('status', 'held');
      break;
    }
    default:
      return json({ error: 'Unknown action' }, 400);
  }

  await Promise.all(
    bookIds.map((id) =>
      writeBookAudit({
        bookId: id,
        action: `order_${body.action}`,
        actorType: 'admin',
        actorId: admin,
        metadata: { order_no: order.order_no },
      })
    )
  );
  return json({ success: true });
}
