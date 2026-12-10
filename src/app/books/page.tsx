// bufaisal.ae/books — public used-books shop.
//
// Reads ONLY book_items (status='published'). The furniture homepage feed,
// /shop and their 1000-row cap are unaffected by any number of books.

import { Metadata } from 'next';
import { createClient } from '@supabase/supabase-js';
import BooksClient from './books-client';
import {
  BOOKS_PAGE_SIZE,
  BOOK_CARD_COLUMNS,
  escapeJsonLd,
  getBookCategoryBySlug,
  sanitizeBookSearch,
  type PublicBook,
} from '@/lib/books';

export const dynamic = 'force-dynamic';

const BASE_URL = 'https://bufaisal.ae';

interface Props {
  searchParams: { category?: string; q?: string; page?: string };
}

function parsePage(raw: string | undefined): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 50 ? n : 1;
}

async function getBooks(categorySlug: string | undefined, q: string, page: number) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return { books: [] as PublicBook[], total: 0 };
  const supabase = createClient(url, key);

  let query = supabase
    .from('book_items')
    .select(BOOK_CARD_COLUMNS, { count: 'exact' })
    .eq('status', 'published')
    .order('published_at', { ascending: false })
    .order('id', { ascending: false })
    .range(0, page * BOOKS_PAGE_SIZE - 1);

  const cat = getBookCategoryBySlug(categorySlug);
  if (cat) query = query.eq('published_category', cat.name);

  const term = sanitizeBookSearch(q);
  if (term) {
    query = query.or(
      `published_title.ilike.%${term}%,published_author.ilike.%${term}%,published_isbn_13.ilike.%${term}%,published_series_name.ilike.%${term}%`
    );
  }

  const { data, count, error } = await query;
  if (error) {
    console.error('[books] feed query failed:', error.message);
    return { books: [] as PublicBook[], total: 0 };
  }
  return { books: (data ?? []) as unknown as PublicBook[], total: count ?? 0 };
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const cat = getBookCategoryBySlug(searchParams.category);
  const q = sanitizeBookSearch(searchParams.q ?? '');

  const title = cat
    ? `Used ${cat.name} Books in UAE | Bufaisal Books`
    : 'Used Books in UAE — Buy Second-Hand Books Online | Bufaisal Books';
  const description = cat
    ? `Shop second-hand ${cat.name.toLowerCase()} books from AED 10. Real photos of every copy, honest condition, delivery across the UAE from Ajman.`
    : 'Buy used books in the UAE from AED 10. Fiction, self-help, business, kids and Arabic books — real photos of every copy, honest condition, delivery from Ajman.';
  const canonical = cat ? `${BASE_URL}/books?category=${cat.slug}` : `${BASE_URL}/books`;

  return {
    title: { absolute: title },
    description,
    alternates: { canonical: q ? `${BASE_URL}/books?q=${encodeURIComponent(q)}` : canonical },
    robots: q ? { index: false, follow: true } : undefined,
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
  const cat = getBookCategoryBySlug(searchParams.category);
  const q = searchParams.q ?? '';
  const { books, total } = await getBooks(cat?.slug, q, page);

  const breadcrumb = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: BASE_URL },
      { '@type': 'ListItem', position: 2, name: 'Books', item: `${BASE_URL}/books` },
      ...(cat ? [{ '@type': 'ListItem', position: 3, name: cat.name }] : []),
    ],
  };

  const itemList = books.length
    ? {
        '@context': 'https://schema.org',
        '@type': 'ItemList',
        numberOfItems: books.length,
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
      {itemList && !q && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: escapeJsonLd(itemList) }} />
      )}
      <BooksClient
        books={books}
        total={total}
        page={page}
        activeCategory={cat?.slug ?? null}
        query={q}
      />
    </>
  );
}
