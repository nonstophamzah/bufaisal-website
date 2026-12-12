// Admin CSV export (opens in Excel / Google Sheets) — all Faisal Books data
// for analysis. ?type=
//   books        every book, every status (status column to filter on)
//   orders       one row per order (customer, delivery, fee, total, status)
//   order_items  one row per book in an order (with order no + customer)
//   activity     audit log (uploaded, approved, sold, … with who + when)
// Paged 1000 rows at a time (PostgREST cap). Heavy blobs left out:
// lookup_raw and the stored Product schema (rebuildable from other columns).

import { NextRequest, NextResponse } from 'next/server';
import { unstable_noStore as noStore } from 'next/cache';
import { rateLimit } from '@/lib/rate-limit';
import { verifyAdmin } from '@/lib/verify-admin';
import { booksDb } from '@/lib/books-server';
import { toCsv } from '@/lib/csv';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';
export const maxDuration = 60;

const BOOK_EXCLUDE = new Set(['lookup_raw', 'ai_product_schema', 'published_product_schema']);

async function fetchAll(table: string, select: string, order: string): Promise<Array<Record<string, unknown>>> {
  const out: Array<Record<string, unknown>> = [];
  for (let from = 0; from < 200_000; from += 1000) {
    const { data, error } = await booksDb().from(table).select(select).order(order, { ascending: true }).range(from, from + 999);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as unknown as Array<Record<string, unknown>>;
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

export async function GET(request: NextRequest) {
  noStore();
  const admin = verifyAdmin(request);
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0] || 'unknown';
  if (!rateLimit(`admin-books-export-${ip}`, 20, 60_000).allowed) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
  }

  const type = request.nextUrl.searchParams.get('type') ?? 'books';
  try {
    let rows: Array<Record<string, unknown>>;
    let columns: string[] | undefined;
    if (type === 'books') {
      rows = (await fetchAll('book_items', '*', 'created_at')).map((r) => {
        const o: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(r)) if (!BOOK_EXCLUDE.has(k)) o[k] = v;
        o.public_url = r.published_slug ? `https://bufaisal.ae/books/${r.published_slug}` : '';
        return o;
      });
    } else if (type === 'orders') {
      rows = await fetchAll('book_orders', '*', 'created_at');
    } else if (type === 'order_items') {
      const items = await fetchAll(
        'book_order_items',
        '*, book_orders(order_no, status, customer_name, customer_phone, method, emirate, created_at), book_items(shelf_location, published_condition_grade, published_categories, published_author)',
        'id'
      );
      rows = items.map((r) => {
        const o = (r.book_orders ?? {}) as Record<string, unknown>;
        const b = (r.book_items ?? {}) as Record<string, unknown>;
        return {
          order_no: o.order_no, order_status: o.status, order_created_at: o.created_at,
          customer_name: o.customer_name, customer_phone: o.customer_phone, method: o.method, emirate: o.emirate,
          book_id: r.book_id, title: r.title, author: b.published_author, price_aed: r.price_aed,
          condition: b.published_condition_grade, categories: b.published_categories, shelf_location: b.shelf_location, slug: r.slug,
        };
      });
      columns = ['order_no', 'order_status', 'order_created_at', 'customer_name', 'customer_phone', 'method', 'emirate', 'book_id', 'title', 'author', 'price_aed', 'condition', 'categories', 'shelf_location', 'slug'];
    } else if (type === 'activity') {
      rows = await fetchAll('book_audit_log', 'created_at, action, actor_type, actor_id, book_id, metadata', 'created_at');
    } else {
      return NextResponse.json({ error: 'Unknown export type' }, { status: 400 });
    }

    const date = new Date().toISOString().slice(0, 10);
    return new NextResponse(toCsv(rows, columns), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="faisal-books-${type}-${date}.csv"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
