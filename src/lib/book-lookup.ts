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
  /** Popularity + pricing extras (launch spec). Null = unknown. */
  googleRatings: number | null;
  wantToRead: number | null;
  /** Raw format text, e.g. "Paperback", "Mass Market Paperback". */
  format: string | null;
  /** New/list price in AED — only when the source quotes AED. */
  listPriceAed: number | null;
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
/** ISBN-10 → ISBN-13 (978 prefix). Returns null for anything else. */
export function isbn10to13(isbn10: string): string | null {
  if (!/^\d{9}[\dX]$/.test(isbn10)) return null;
  const core = '978' + isbn10.slice(0, 9);
  const sum = core.split('').reduce((acc, d, i) => acc + Number(d) * (i % 2 ? 3 : 1), 0);
  return core + ((10 - (sum % 10)) % 10);
}

/** Same book number? Compares 10- and 13-digit forms. */
function sameIsbn(a: string, b: string): boolean {
  const to13 = (x: string) => (x.length === 10 ? isbn10to13(x) : x);
  return !!a && !!b && to13(a) === to13(b);
}

async function lookupGoogle(isbn: string): Promise<BookLookupResult | null> {
  const key = process.env.GOOGLE_BOOKS_API_KEY;
  const url =
    `https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn}&maxResults=5` +
    (key ? `&key=${encodeURIComponent(key)}` : '');
  const data = (await getJson(url)) as any;
  const items: any[] = Array.isArray(data?.items) ? data.items : [];
  const idsOf = (it: any): Array<{ type: string; identifier: string }> => it?.volumeInfo?.industryIdentifiers ?? [];
  // Google's isbn: search is fuzzy and can return ANOTHER EDITION first
  // (same title, different ISBN). Prefer the exact edition; otherwise keep
  // the text data but never take that edition's ISBNs (2026-12-12 bug).
  const exact = items.find((it) => idsOf(it).some((i) => sameIsbn(normalizeIsbn(i.identifier), isbn)));
  const item = exact ?? items[0];
  const vol = item?.volumeInfo;
  if (!vol || !str(vol.title)) return null;

  const ids = exact ? idsOf(exact) : [];
  const isbn13 = ids.find((i) => i.type === 'ISBN_13')?.identifier ?? (isbn.length === 13 ? isbn : isbn10to13(isbn));
  const isbn10 = ids.find((i) => i.type === 'ISBN_10')?.identifier ?? (isbn.length === 10 ? isbn : null);
  const thumb = str(vol.imageLinks?.thumbnail) ?? str(vol.imageLinks?.smallThumbnail);
  const sale = item?.saleInfo;
  const priceObj = sale?.listPrice ?? sale?.retailPrice;
  const listPriceAed =
    priceObj?.currencyCode === 'AED' && typeof priceObj.amount === 'number' && priceObj.amount > 0 ? priceObj.amount : null;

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
    raw: item,
    googleRatings: typeof vol.ratingsCount === 'number' ? vol.ratingsCount : null,
    wantToRead: null,
    format: null,
    listPriceAed,
  };
}

async function lookupOpenLibrary(isbn: string): Promise<BookLookupResult | null> {
  const data = (await getJson(
    `https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`
  )) as any;
  const b = data?.[`ISBN:${isbn}`];
  if (!b || !str(b.title)) return null;

  // The scanned number is the truth for THIS copy.
  const isbn13 = isbn.length === 13 ? isbn : (b.identifiers?.isbn_13?.[0] ?? isbn10to13(isbn));
  const isbn10 = isbn.length === 10 ? isbn : (b.identifiers?.isbn_10?.[0] ?? null);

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
    googleRatings: null,
    wantToRead: null,
    format: null,
    listPriceAed: null,
  };
}

/**
 * Open Library edition + work shelf counts: physical format and the
 * "want to read" count (popularity signal). Best-effort, never throws.
 */
export async function lookupOpenLibraryExtras(isbn: string): Promise<{ format: string | null; wantToRead: number | null; pageCount: number | null; publishDate: string | null }> {
  const ed = (await getJson(`https://openlibrary.org/isbn/${isbn}.json`)) as any;
  const format = str(ed?.physical_format);
  const pageCount = typeof ed?.number_of_pages === 'number' ? ed.number_of_pages : null;
  const publishDate = str(ed?.publish_date);
  const workKey = str(ed?.works?.[0]?.key);
  let wantToRead: number | null = null;
  if (workKey) {
    const shelves = (await getJson(`https://openlibrary.org${workKey}/bookshelves.json`)) as any;
    const n = shelves?.counts?.want_to_read;
    if (typeof n === 'number') wantToRead = n;
  }
  return { format, wantToRead, pageCount, publishDate };
}

export async function lookupIsbn(rawIsbn: string | null | undefined): Promise<BookLookupResult | null> {
  const isbn = normalizeIsbn(rawIsbn);
  if (!isbn) return null;
  const [google, extras] = await Promise.all([
    lookupGoogle(isbn),
    lookupOpenLibraryExtras(isbn).catch(() => null),
  ]);
  const base = google ?? (await lookupOpenLibrary(isbn));
  if (!base) return null;
  return {
    ...base,
    wantToRead: extras?.wantToRead ?? base.wantToRead,
    format: extras?.format ?? base.format,
    pageCount: base.pageCount ?? extras?.pageCount ?? null,
    publishedDate: base.publishedDate ?? extras?.publishDate ?? null,
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */
