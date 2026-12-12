// Public checkout endpoint for bufaisal.ae/books/cart.
//
// Creates a book_orders row and HOLDS every book for BOOK_HOLD_HOURS via
// the create_book_order() Postgres function (migration 027), which locks
// the rows so two customers can never hold the same one-of-one copy.
// Held books disappear from the public site until an admin completes or
// cancels the order, or the hold expires.

import { NextRequest, NextResponse } from 'next/server';
import { booksDb, getBookSettings } from '@/lib/books-server';
import { deliveryFee } from '@/lib/book-pricing';
import { rateLimit } from '@/lib/rate-limit';
import { verifyOrigin } from '@/lib/verify-origin';
import { BOOK_HOLD_HOURS, UAE_EMIRATES, normalizeUaeMobile } from '@/lib/books';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function text(v: unknown, max: number): string | null {
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;
}

export async function POST(request: NextRequest) {
  if (!verifyOrigin(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0] || 'unknown';
  if (!rateLimit(`book-orders-${ip}`, 20, 10 * 60_000).allowed) {
    return NextResponse.json({ error: 'Too many orders from this connection. Please message us on WhatsApp.' }, { status: 429 });
  }

  const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b) return NextResponse.json({ error: 'Bad request' }, { status: 400 });

  const ids = Array.isArray(b.book_ids) ? b.book_ids.filter((x): x is string => typeof x === 'string' && UUID.test(x)) : [];
  if (ids.length === 0 || ids.length > 30) return NextResponse.json({ error: 'Your cart is empty.' }, { status: 400 });

  const name = text(b.name, 80);
  if (!name || name.length < 2) return NextResponse.json({ error: 'Please enter your name.' }, { status: 400 });

  const phone = normalizeUaeMobile(typeof b.phone === 'string' ? b.phone : '');
  if (!phone) return NextResponse.json({ error: 'Please enter a UAE mobile number (05X XXX XXXX).' }, { status: 400 });

  const method = b.method === 'pickup' ? 'pickup' : b.method === 'delivery' ? 'delivery' : null;
  if (!method) return NextResponse.json({ error: 'Choose delivery or pickup.' }, { status: 400 });

  const emirate = method === 'delivery' ? text(b.emirate, 40) : null;
  const area = method === 'delivery' ? text(b.area, 160) : null;
  if (method === 'delivery' && (!emirate || !(UAE_EMIRATES as readonly string[]).includes(emirate) || !area)) {
    return NextResponse.json({ error: 'Choose your emirate and enter your area.' }, { status: 400 });
  }

  const { data, error } = await booksDb().rpc('create_book_order', {
    p_book_ids: ids,
    p_name: name,
    p_phone: phone,
    p_method: method,
    p_emirate: emirate,
    p_area: area,
    p_note: text(b.note, 500),
    p_source: text(b.source, 10),
    p_hold_hours: BOOK_HOLD_HOURS,
  });

  if (error) {
    console.error('[books/orders] create failed:', error.message);
    return NextResponse.json({ error: 'Could not save the order. Please try again.' }, { status: 500 });
  }

  const r = data as {
    ok: boolean;
    error?: string;
    unavailable?: string[];
    order_id?: string;
    order_no?: string;
    hold_expires_at?: string;
    subtotal?: number;
  };
  if (!r.ok) {
    return NextResponse.json(
      { error: 'Some books were just taken by another customer.', unavailable: r.unavailable ?? [] },
      { status: 409 }
    );
  }

  // Delivery fee — computed HERE from admin settings (never trusted from the
  // browser) on the subtotal the database just locked in. Written onto the
  // new order row; create_book_order() itself is unchanged (migration 029).
  const subtotal = Number(r.subtotal ?? 0);
  const settings = await getBookSettings();
  const fee = deliveryFee(method, emirate, subtotal, settings.delivery);
  const total = fee === null ? null : subtotal + fee;
  if (r.order_id) {
    const { error: feeErr } = await booksDb()
      .from('book_orders')
      .update({ delivery_fee_aed: fee, total_aed: total })
      .eq('id', r.order_id);
    if (feeErr) console.error('[books/orders] fee write failed:', feeErr.message);
  }

  // Shelf/box codes go into the WhatsApp draft so staff can find each copy.
  // Read server-side only (never exposed on public pages). Best-effort.
  const locations: Record<string, string> = {};
  const { data: locRows } = await booksDb().from('book_items').select('id, shelf_location').in('id', ids);
  (locRows ?? []).forEach((row: { id: string; shelf_location: string | null }) => {
    if (row.shelf_location) locations[row.id] = row.shelf_location;
  });

  return NextResponse.json({
    success: true,
    locations,
    delivery_fee: fee,
    total,
    order_no: r.order_no,
    hold_expires_at: r.hold_expires_at,
    subtotal: r.subtotal,
    phone,
  });
}
