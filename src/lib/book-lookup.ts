// Server-only ISBN lookup for the books pipeline.
//
// Google Books first, Open Library as backup — both free, no key needed.
// Returns null when neither knows the ISBN (old / local / Arabic books);
// the AI then works from the cover photos alone and flags the row.

import { normalizeIsbn } from '@/lib/books';

export interface BookLookupResult {
  source: 'google_books' | 'open_library';
  isbn13: string | null;
  isbn10: string | null;
  title: string | null;
  subtitle: string | null;
  authors: string[];
  publisher: string | null;
  publishedDate: string | null;
  pageCount: number | null;
  language: string | null;
  description: string | null;
  categories: string[];
  coverUrl: string | null;
  raw: unknown;
}

const TIMEOUT_MS = 8000;

async function getJson(url: string): Promise<unknown | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
async function lookupGoogle(isbn: string): Promise<BookLookupResult | null> {
  const key = process.env.GOOGLE_BOOKS_API_KEY;
  const url =
    `https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn}&maxResults=1` +
    (key ? `&key=${encodeURIComponent(key)}` : '');
  const data = (await getJson(url)) as any;
  const vol = data?.items?.[0]?.volumeInfo;
  if (!vol || !str(vol.title)) return null;

  const ids: Array<{ type: string; identifier: string }> = vol.industryIdentifiers ?? [];
  const isbn13 = ids.find((i) => i.type === 'ISBN_13')?.identifier ?? null;
  const isbn10 = ids.find((i) => i.type === 'ISBN_10')?.identifier ?? null;
  const thumb = str(vol.imageLinks?.thumbnail) ?? str(vol.imageLinks?.smallThumbnail);

  return {
    source: 'google_books',
    isbn13,
    isbn10,
    title: str(vol.title),
    subtitle: str(vol.subtitle),
    authors: Array.isArray(vol.authors) ? vol.authors.filter((a: unknown) => typeof a === 'string') : [],
    publisher: str(vol.publisher),
    publishedDate: str(vol.publishedDate),
    pageCount: typeof vol.pageCount === 'number' && vol.pageCount > 0 ? vol.pageCount : null,
    language: str(vol.language),
    description: str(vol.description),
    categories: Array.isArray(vol.categories) ? vol.categories.filter((c: unknown) => typeof c === 'string') : [],
    coverUrl: thumb ? thumb.replace(/^http:/, 'https:') : null,
    raw: data.items[0],
  };
}

async function lookupOpenLibrary(isbn: string): Promise<BookLookupResult | null> {
  const data = (await getJson(
    `https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`
  )) as any;
  const b = data?.[`ISBN:${isbn}`];
  if (!b || !str(b.title)) return null;

  const isbn13 = b.identifiers?.isbn_13?.[0] ?? (isbn.length === 13 ? isbn : null);
  const isbn10 = b.identifiers?.isbn_10?.[0] ?? (isbn.length === 10 ? isbn : null);

  // jscmd=data has no description; the works record sometimes does.
  let description: string | null = null;
  const workKey = await (async () => {
    const ed = (await getJson(`https://openlibrary.org/isbn/${isbn}.json`)) as any;
    return str(ed?.works?.[0]?.key);
  })();
  if (workKey) {
    const work = (await getJson(`https://openlibrary.org${workKey}.json`)) as any;
    description = str(typeof work?.description === 'string' ? work.description : work?.description?.value);
  }

  return {
    source: 'open_library',
    isbn13,
    isbn10,
    title: str(b.title),
    subtitle: str(b.subtitle),
    authors: Array.isArray(b.authors) ? b.authors.map((a: any) => a?.name).filter(Boolean) : [],
    publisher: str(b.publishers?.[0]?.name),
    publishedDate: str(b.publish_date),
    pageCount: typeof b.number_of_pages === 'number' ? b.number_of_pages : null,
    language: null,
    description,
    categories: Array.isArray(b.subjects) ? b.subjects.slice(0, 8).map((s: any) => s?.name).filter(Boolean) : [],
    coverUrl: str(b.cover?.large) ?? str(b.cover?.medium),
    raw: b,
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export async function lookupIsbn(rawIsbn: string | null | undefined): Promise<BookLookupResult | null> {
  const isbn = normalizeIsbn(rawIsbn);
  if (!isbn) return null;
  return (await lookupGoogle(isbn)) ?? (await lookupOpenLibrary(isbn));
}
