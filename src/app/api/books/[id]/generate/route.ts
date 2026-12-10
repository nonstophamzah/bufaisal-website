// Internal trigger for one book's lookup + AI (Bearer INTERNAL_API_SECRET).
// The logic lives in src/lib/book-generate.ts; uploads and Regenerate call
// it in-process. This route stays for manual re-runs / backlog scripts.

import { NextRequest, NextResponse } from 'next/server';
import { generateBook } from '@/lib/book-generate';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const secret = process.env.INTERNAL_API_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const body = (await request.json().catch(() => ({}))) as { force?: boolean };
  const result = await generateBook(params.id, { force: !!body.force });
  return NextResponse.json(result.body, { status: result.status });
}
