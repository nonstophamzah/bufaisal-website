// bufaisal.ae/books — public used-books shop.
//
// Reads ONLY book_items (status='published'). The furniture homepage feed,
// /shop and their 1000-row cap are unaffected by any number of books.
//
// Filters + sort live in the URL (shareable): category, q, price, cond,
// lang, sort, page. Canonical = /books or /books?category=<slug>; any other
// filter/search combination is noindex,follow (same rule as /shop).

import { Metadata } from 'next';
import { unstable_noStore as noStore } from 'next/cache';
import type { SupabaseClient } from '@supabase/supabase-js';
import BooksClient, { type Shelf } from './books-client';
import { booksPublicDb, releaseExpiredBookHolds } from '@/lib/books-server';
import {
  BOOKS_PAGE_SIZE,
  BOOK_CARD_COLUMNS,
  BOOK_CATEGORIES,
  BOOK_KEYWORDS,
  escapeJsonLd,
  getBookCategoryBySlug,
  parseBookFilters,
  sanitizeBookSearch,
  type BookFilters,
  type PublicBook,
} from '@/lib/books';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const BASE_URL = 'https://bufaisal.ae';


interface Props {
  searchParams: Record<string, string | undefined>;
}

function parsePage(raw: string | undefined): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 50 ? n : 1;
}

// Fresh read on every request — never Next's data cache (see booksPublicDb).
function anon() {
  noStore();
  return booksPublicDb();
}

function isFiltered(f: BookFilters): boolean {
  return !!(f.q || f.price || f.cond || f.lang || f.sort !== 'new');
}

async function getBooks(supabase: SupabaseClient, f: BookFilters, page: number) {
  let query = supabase
    .from('book_items')
    .select(BOOK_CARD_COLUMNS, { count: 'exact' })
    .eq('status', 'published');

  const cat = getBookCategoryBySlug(f.category);
  if (cat) query = query.contains('published_categories', [cat.name]);
  if (f.price) query = f.price === '25' ? query.gte('published_price_aed', 25) : query.eq('published_price_aed', Number(f.price));
  if (f.cond) query = query.eq('published_condition_grade', f.cond);
  if (f.lang) query = query.ilike('published_language', f.lang);

  const term = sanitizeBookSearch(f.q);
  if (term) {
    query = query.or(
      `published_title.ilike.%${term}%,published_author.ilike.%${term}%,published_isbn_13.ilike.%${term}%,published_series_name.ilike.%${term}%`
    );
  }

  switch (f.sort) {
    case 'price_asc':
      query = query.order('published_price_aed', { ascending: true });
      break;
    case 'price_desc':
      query = query.order('published_price_aed', { ascending: false });
      break;
    case 'title':
      query = query.order('published_title', { ascending: true });
      break;
    default:
      query = query.order('published_at', { ascending: false });
  }
  query = query.order('id', { ascending: false }).range(0, page * BOOKS_PAGE_SIZE - 1);

  const { data, count, error } = await query;
  if (error) {
    console.error('[books] feed query failed:', error.message);
    return { books: [] as PublicBook[], total: 0 };
  }
  return { books: (data ?? []) as unknown as PublicBook[], total: count ?? 0 };
}

/**
 * Book count per category + distinct total, in ONE query (migration 029
 * `book_category_counts()`). A book counts in every category it carries;
 * `__all` counts it once. Falls back to per-category head counts if the
 * function is missing.
 */
async function getCategoryCounts(supabase: SupabaseClient): Promise<Record<string, number>> {
  const { data, error } = await supabase.rpc('book_category_counts');
  if (!error && data) {
    const d = data as { total: number; categories: Record<string, number> };
    const out: Record<string, number> = { __all: d.total ?? 0 };
    for (const c of BOOK_CATEGORIES) out[c.slug] = d.categories?.[c.name] ?? 0;
    return out;
  }
  const entries = await Promise.all(
    BOOK_CATEGORIES.map(async (c) => {
      const { count } = await supabase
        .from('book_items')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'published')
        .contains('published_categories', [c.name]);
      return [c.slug, count ?? 0] as const;
    })
  );
  const { count: all } = await supabase.from('book_items').select('id', { count: 'exact', head: true }).eq('status', 'published');
  return { ...Object.fromEntries(entries), __all: all ?? 0 };
}

async function getShelves(supabase: SupabaseClient): Promise<Shelf[]> {
  const base = () =>
    supabase.from('book_items').select(BOOK_CARD_COLUMNS).eq('status', 'published').limit(12);
  const [fresh, cheap, kids] = await Promise.all([
    base().order('published_at', { ascending: false }),
    base().eq('published_price_aed', 10).order('published_at', { ascending: false }),
    base().contains('published_categories', ["Children's Books"]).order('published_at', { ascending: false }),
  ]);
  const shelves: Shelf[] = [
    { id: 'new', en: 'Just added', ar: 'وصل حديثاً', href: '/books', books: (fresh.data ?? []) as unknown as PublicBook[] },
    { id: 'aed10', en: 'AED 10 books', ar: 'كتب بـ 10 دراهم', href: '/books?price=10', books: (cheap.data ?? []) as unknown as PublicBook[] },
    { id: 'kids', en: "Children's books", ar: 'كتب أطفال', href: '/books?category=children', books: (kids.data ?? []) as unknown as PublicBook[] },
  ];
  return shelves.filter((s) => s.books.length > 0);
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const f = parseBookFilters(searchParams);
  const cat = getBookCategoryBySlug(f.category);
  const q = sanitizeBookSearch(f.q);

  const title = cat
    ? `Used ${cat.name} Books in UAE | Bufaisal Books`
    : 'Used Books in UAE — Buy Second-Hand Books Online | Bufaisal Books';
  const description = cat
    ? `Shop second-hand ${cat.name.toLowerCase()} books from AED 10. Real photos of every copy, honest condition, delivery across all UAE.`
    : 'Buy used books in the UAE from AED 10. Fiction, self-help, business, kids and Arabic books — real photos of every copy, honest condition, delivery across all UAE.';
  const canonical = cat ? `${BASE_URL}/books?category=${cat.slug}` : `${BASE_URL}/books`;
  const filtered = isFiltered(f) || !!q;

  return {
    title: { absolute: title },
    description,
    keywords: BOOK_KEYWORDS,
    alternates: { canonical: q ? `${BASE_URL}/books?q=${encodeURIComponent(q)}` : canonical },
    robots: filtered ? { index: false, follow: true } : undefined,
    openGraph: {
      title,
      description,
      url: canonical,
      type: 'website',
      images: [{ url: `${BASE_URL}/og-default.png`, width: 1200, height: 630 }],
    },
    twitter: { card: 'summary_large_image', title, description, images: [`${BASE_URL}/og-default.png`] },
  };
}

export default async function BooksPage({ searchParams }: Props) {
  const page = parsePage(searchParams.page);
  const f = parseBookFilters(searchParams);
  const cat = getBookCategoryBySlug(f.category);
  const supabase = anon();
  // Expired 12-hour holds go back on sale before we read the catalog.
  await releaseExpiredBookHolds();

  const landing = !cat && !isFiltered(f) && page === 1;
  const [{ books, total }, counts, shelves] = supabase
    ? await Promise.all([
        getBooks(supabase, f, page),
        getCategoryCounts(supabase),
        landing ? getShelves(supabase) : Promise.resolve([] as Shelf[]),
      ])
    : [{ books: [] as PublicBook[], total: 0 }, {} as Record<string, number>, [] as Shelf[]];

  const breadcrumb = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: BASE_URL },
      { '@type': 'ListItem', position: 2, name: 'Books', item: `${BASE_URL}/books` },
      ...(cat ? [{ '@type': 'ListItem', position: 3, name: cat.name }] : []),
    ],
  };

  const itemList =
    books.length && !isFiltered(f)
      ? {
          '@context': 'https://schema.org',
          '@type': 'ItemList',
          numberOfItems: Math.min(books.length, BOOKS_PAGE_SIZE),
          itemListElement: books.slice(0, BOOKS_PAGE_SIZE).map((b, i) => ({
            '@type': 'ListItem',
            position: i + 1,
            url: `${BASE_URL}/books/${b.published_slug}`,
            name: b.published_title,
          })),
        }
      : null;

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: escapeJsonLd(breadcrumb) }} />
      {itemList && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: escapeJsonLd(itemList) }} />}
      <BooksClient books={books} total={total} page={page} filters={f} counts={counts} shelves={shelves} />
    </>
  );
}
