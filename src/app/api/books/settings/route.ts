// Public: delivery fees + free-delivery threshold for the books cart.
// Nothing else from book_settings is exposed.

import { NextResponse } from 'next/server';
import { unstable_noStore as noStore } from 'next/cache';
import { getBookSettings } from '@/lib/books-server';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

export async function GET() {
  noStore();
  const s = await getBookSettings();
  return NextResponse.json(
    { fees: s.delivery.fees, freeThreshold: s.delivery.freeThreshold },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
