// Background processor for one book: ISBN lookup + AI listing.
//
// Mirrors /api/items/[id]/generate-listing for furniture, but books-only:
//   1. If the worker gave no ISBN, Haiku reads it off the back-cover photo.
//   2. Google Books → Open Library lookup.
//   3. Sonnet writes the listing (original summary, SEO title/meta, category).
//   4. status 'processing' → 'pending'. Every failure STILL lands in
//      'pending' with a flag — a book is never stuck in 'processing'.
//
// Auth: Bearer INTERNAL_API_SECRET (called by kickoffBookGeneration()).

import { NextRequest, NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { CLAUDE_MODEL, CLAUDE_SONNET_MODEL } from '@/lib/ai';
import { lookupIsbn, type BookLookupResult } from '@/lib/book-lookup';
import {
  BOOK_ISBN_EXTRACT_PROMPT,
  BOOK_PROMPT_VERSION,
  buildBookListingPrompt,
} from '@/lib/book-prompt';
import { BOOK_CATEGORY_NAMES, bookPhotoUrl, isValidIsbn, normalizeIsbn } from '@/lib/books';
import { writeBookAudit } from '@/lib/books-server';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

interface AiListing {
  title: string;
  subtitle: string | null;
  author: string | null;
  category: string;
  format: string | null;
  language: string | null;
  series_name: string | null;
  series_number: number | null;
  reading_age: string | null;
  summary: string;
  seo_title: string;
  meta_description: string;
  confidence: number;
  flags: string[];
}

function extractJson(text: string): unknown {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('no json object');
  return JSON.parse(text.slice(start, end + 1));
}

function nullableStr(v: unknown, max = 300): string | null {
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;
}

function validateListing(raw: unknown): AiListing {
  if (!raw || typeof raw !== 'object') throw new Error('not an object');
  const o = raw as Record<string, unknown>;
  const title = nullableStr(o.title);
  const summary = nullableStr(o.summary, 2000);
  if (!title) throw new Error('missing title');
  if (!summary) throw new Error('missing summary');
  const category =
    typeof o.category === 'string' && BOOK_CATEGORY_NAMES.includes(o.category) ? o.category : 'Other';
  const confidence =
    typeof o.confidence === 'number' && o.confidence >= 0 && o.confidence <= 1 ? o.confidence : 0.5;
  const seriesNumber =
    typeof o.series_number === 'number' && Number.isInteger(o.series_number) ? o.series_number : null;
  return {
    title,
    subtitle: nullableStr(o.subtitle),
    author: nullableStr(o.author),
    category,
    format: nullableStr(o.format, 40),
    language: nullableStr(o.language, 40),
    series_name: nullableStr(o.series_name),
    series_number: seriesNumber,
    reading_age: nullableStr(o.reading_age, 40),
    summary,
    seo_title: (nullableStr(o.seo_title, 120) ?? title).slice(0, 70),
    meta_description: (nullableStr(o.meta_description, 300) ?? '').slice(0, 160),
    confidence,
    flags: Array.isArray(o.flags) ? o.flags.filter((f): f is string => typeof f === 'string').slice(0, 10) : [],
  };
}

async function readIsbnFromPhoto(client: Anthropic, backUrl: string): Promise<string | null> {
  try {
    const msg = await client.messages.create({
      model: CLAUDE_MODEL,
      max_tokens: 100,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'url', url: bookPhotoUrl(backUrl, 1600) ?? backUrl } },
            { type: 'text', text: BOOK_ISBN_EXTRACT_PROMPT },
          ],
        },
      ],
    });
    const text = msg.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
    const parsed = extractJson(text) as { isbn?: unknown };
    const isbn = normalizeIsbn(typeof parsed.isbn === 'string' ? parsed.isbn : '');
    return isValidIsbn(isbn) ? isbn : null;
  } catch (err) {
    console.error('[books/generate] ISBN read failed:', err);
    return null;
  }
}

export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const secret = process.env.INTERNAL_API_SECRET;
  const auth = request.headers.get('authorization');
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as { force?: boolean };
  const id = params.id;

  const { data: book, error } = await supabaseAdmin
    .from('book_items')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  if (error || !book) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  // Only process fresh rows, unless an admin hit Regenerate (force).
  if (book.status !== 'processing' && !(body.force && book.status === 'pending')) {
    return NextResponse.json({ skipped: true, status: book.status });
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    await supabaseAdmin
      .from('book_items')
      .update({ status: 'pending', ai_flags: ['ai_auth_error'] })
      .eq('id', id);
    return NextResponse.json({ error: 'ANTHROPIC_API_KEY not configured' }, { status: 500 });
  }
  const client = new Anthropic({ apiKey, timeout: 60_000, maxRetries: 1 });

  const flags: string[] = [];

  // 1. ISBN — worker's typed/scanned value first, else read the back photo.
  let isbn = normalizeIsbn(book.worker_isbn);
  if (!isValidIsbn(isbn)) {
    isbn = (await readIsbnFromPhoto(client, book.worker_photo_back_url)) ?? '';
    if (!isbn) flags.push('isbn_unreadable');
  }

  // 2. Lookup.
  let lookup: BookLookupResult | null = null;
  if (isbn) {
    lookup = await lookupIsbn(isbn);
    if (!lookup) flags.push('no_lookup_data');
  }

  const lookupUpdate = {
    lookup_source: lookup?.source ?? 'none',
    lookup_isbn_13: lookup?.isbn13 ?? (isbn.length === 13 ? isbn : null),
    lookup_isbn_10: lookup?.isbn10 ?? (isbn.length === 10 ? isbn : null),
    lookup_title: lookup?.title ?? null,
    lookup_subtitle: lookup?.subtitle ?? null,
    lookup_authors: lookup?.authors ?? null,
    lookup_publisher: lookup?.publisher ?? null,
    lookup_published_date: lookup?.publishedDate ?? null,
    lookup_page_count: lookup?.pageCount ?? null,
    lookup_language: lookup?.language ?? null,
    lookup_description: lookup?.description ?? null,
    lookup_categories: lookup?.categories ?? null,
    lookup_cover_url: lookup?.coverUrl ?? null,
    lookup_raw: (lookup?.raw as object) ?? null,
  };

  // 3. AI listing (max 2 attempts).
  const lookupForPrompt = lookup
    ? {
        isbn_13: lookup.isbn13,
        isbn_10: lookup.isbn10,
        title: lookup.title,
        subtitle: lookup.subtitle,
        authors: lookup.authors,
        publisher: lookup.publisher,
        published_date: lookup.publishedDate,
        page_count: lookup.pageCount,
        language: lookup.language,
        categories: lookup.categories,
        description: lookup.description?.slice(0, 3000) ?? null,
      }
    : null;

  const photos = [book.worker_photo_front_url, book.worker_photo_back_url, book.worker_photo_3_url]
    .filter((u): u is string => typeof u === 'string' && u.startsWith('https://'))
    .map((u) => bookPhotoUrl(u, 1200) ?? u);

  let listing: AiListing | null = null;
  let lastErr = '';
  for (let attempt = 0; attempt < 2 && !listing; attempt++) {
    try {
      const msg = await client.messages.create({
        model: CLAUDE_SONNET_MODEL,
        max_tokens: 1500,
        system: buildBookListingPrompt(),
        messages: [
          {
            role: 'user',
            content: [
              ...photos.map((url) => ({ type: 'image' as const, source: { type: 'url' as const, url } })),
              {
                type: 'text',
                text:
                  `LOOKUP DATA:\n${JSON.stringify(lookupForPrompt, null, 2)}\n\n` +
                  `STAFF INPUT:\ncondition: ${book.worker_condition_grade}\nprice_aed: ${book.worker_price_aed}\n` +
                  (book.worker_note ? `note: ${String(book.worker_note).slice(0, 500)}\n` : '') +
                  `\nPhotos in order: front cover, back cover${photos.length > 2 ? ', extra photo' : ''}.`,
              },
            ],
          },
        ],
      });
      const text = msg.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
      listing = validateListing(extractJson(text));
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
      console.error(`[books/generate] attempt ${attempt + 1} failed for ${id}:`, lastErr);
    }
  }

  const update: Record<string, unknown> = { ...lookupUpdate, status: 'pending', ai_model: BOOK_PROMPT_VERSION };
  if (listing) {
    Object.assign(update, {
      ai_title: listing.title,
      ai_subtitle: listing.subtitle,
      ai_author: listing.author ?? lookup?.authors?.join(', ') ?? null,
      ai_category: listing.category,
      ai_format: listing.format,
      ai_language: listing.language,
      ai_series_name: listing.series_name,
      ai_series_number: listing.series_number,
      ai_reading_age: listing.reading_age,
      ai_summary: listing.summary,
      ai_seo_title: listing.seo_title,
      ai_meta_description: listing.meta_description,
      ai_confidence: listing.confidence,
      ai_flags: Array.from(new Set([...flags, ...listing.flags])),
      ai_completed_at: new Date().toISOString(),
    });
  } else {
    update.ai_flags = Array.from(new Set([...flags, 'ai_failed']));
    update.ai_confidence = 0;
  }

  const { error: upErr } = await supabaseAdmin.from('book_items').update(update).eq('id', id);
  if (upErr) {
    console.error(`[books/generate] update failed for ${id}:`, upErr.message);
    return NextResponse.json({ error: upErr.message }, { status: 500 });
  }

  await writeBookAudit({
    bookId: id,
    action: listing ? 'ai_completed' : 'ai_failed',
    actorType: 'ai',
    actorId: BOOK_PROMPT_VERSION,
    metadata: { isbn: isbn || null, lookup_source: update.lookup_source, flags: update.ai_flags, error: listing ? null : lastErr },
  });

  return NextResponse.json({ success: true, ai: !!listing });
}
