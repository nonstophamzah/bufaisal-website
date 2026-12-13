// Small Claude Haiku helpers for Faisal Books (2026-12-13):
//  - checkWidelyKnown(): is this a widely known, in-demand title? (Popular flag)
//  - widelyKnownCached(): same, cached per ISBN in book_isbn_cache (migration 030)
//  - readTitleFromCover(): title + author from the front-cover photo, for
//    books that no catalogue knows.
// Server only. Every helper is best-effort: on any failure it returns null
// and the caller carries on.

import Anthropic from '@anthropic-ai/sdk';
import { CLAUDE_MODEL } from '@/lib/ai';
import { booksDb } from '@/lib/books-server';
import { bookPhotoUrl, normalizeIsbn } from '@/lib/books';

function client(): Anthropic | null {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  return apiKey ? new Anthropic({ apiKey, timeout: 20_000, maxRetries: 1 }) : null;
}

function firstJson(text: string): Record<string, unknown> | null {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    return JSON.parse(m[0]) as Record<string, unknown>;
  } catch {
    return null;
  }
}

const WIDELY_KNOWN_PROMPT = `You help a used-book shop in the UAE decide which books to put on its "Popular" shelf.
Answer TRUE only if this exact title is widely known and in demand with general readers: an international bestseller, a recognised classic, a viral / BookTok hit, a famous series, or a well-known business or self-help book (e.g. "Rich Dad Poor Dad", "Traction", "Atomic Habits", "The Hunger Games" books).
Answer FALSE for ordinary, niche, academic, local or little-known titles, and when you are not sure. Be strict: most books are FALSE.
Reply with ONLY JSON: {"widely_known": true|false, "reason": "<max 8 words, e.g. 'International bestseller, Hunger Games prequel'>"}`;

export interface WidelyKnown {
  widelyKnown: boolean;
  reason: string | null;
}

export async function checkWidelyKnown(title: string, author: string | null): Promise<WidelyKnown | null> {
  const c = client();
  if (!c || !title.trim()) return null;
  try {
    const msg = await c.messages.create({
      model: CLAUDE_MODEL,
      max_tokens: 80,
      system: WIDELY_KNOWN_PROMPT,
      messages: [{ role: 'user', content: `Title: ${title.slice(0, 200)}\nAuthor: ${(author ?? 'unknown').slice(0, 120)}` }],
    });
    const text = msg.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
    const o = firstJson(text);
    if (!o || typeof o.widely_known !== 'boolean') return null;
    return { widelyKnown: o.widely_known, reason: typeof o.reason === 'string' ? o.reason.slice(0, 80) : null };
  } catch (err) {
    console.error('[books/ai] widely-known check failed:', err);
    return null;
  }
}

/**
 * Widely-known verdict, cached per ISBN (book_isbn_cache.ai_widely_known).
 * Only UPDATEs an existing cache row — the lookup creates the row first, and
 * inserting here would wrongly mark the ISBN "not found" for the lookup.
 */
export async function widelyKnownCached(
  rawIsbn: string | null | undefined,
  title: string | null,
  author: string | null,
  opts: { refresh?: boolean } = {}
): Promise<WidelyKnown | null> {
  if (!title) return null;
  const isbn = normalizeIsbn(rawIsbn);
  const db = booksDb();
  if (isbn && !opts.refresh) {
    const { data } = await db
      .from('book_isbn_cache')
      .select('ai_widely_known, ai_widely_known_reason, ai_checked_at')
      .eq('isbn', isbn)
      .maybeSingle();
    if (data?.ai_checked_at && typeof data.ai_widely_known === 'boolean') {
      return { widelyKnown: data.ai_widely_known, reason: data.ai_widely_known_reason ?? null };
    }
  }
  const verdict = await checkWidelyKnown(title, author);
  if (verdict && isbn) {
    const { error } = await db
      .from('book_isbn_cache')
      .update({ ai_widely_known: verdict.widelyKnown, ai_widely_known_reason: verdict.reason, ai_checked_at: new Date().toISOString() })
      .eq('isbn', isbn);
    if (error) console.error('[books/ai] widely-known cache write failed:', error.message);
  }
  return verdict;
}

const COVER_PROMPT = `This is the front cover (and maybe spine) of a book photographed on a phone.
Read the book's TITLE, SUBTITLE and AUTHOR exactly as printed. Ignore taglines, quotes and "bestselling author of…" lines.
Reply with ONLY JSON: {"title": "<title or null>", "subtitle": "<subtitle or null>", "author": "<author name(s) or null>"}`;

export async function readTitleFromCover(
  frontUrl: string
): Promise<{ title: string | null; subtitle: string | null; author: string | null } | null> {
  const c = client();
  if (!c || !frontUrl.startsWith('https://')) return null;
  try {
    const msg = await c.messages.create({
      model: CLAUDE_MODEL,
      max_tokens: 150,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'url', url: bookPhotoUrl(frontUrl, 1200) ?? frontUrl } },
            { type: 'text', text: COVER_PROMPT },
          ],
        },
      ],
    });
    const o = firstJson(msg.content.map((b) => (b.type === 'text' ? b.text : '')).join(''));
    if (!o) return null;
    const s = (v: unknown) => (typeof v === 'string' && v.trim() && v.trim().toLowerCase() !== 'null' ? v.trim().slice(0, 200) : null);
    return { title: s(o.title), subtitle: s(o.subtitle), author: s(o.author) };
  } catch (err) {
    console.error('[books/ai] cover read failed:', err);
    return null;
  }
}
