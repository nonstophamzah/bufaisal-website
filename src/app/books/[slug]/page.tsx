// bufaisal.ae/books/<slug> — one physical used copy.
//
// Amazon-style details (title, author, format, edition date, publisher,
// language, pages, ISBN, series, reading age, summary) plus what Amazon
// can't show: photos of THIS copy and its honest condition.

import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { unstable_noStore as noStore } from 'next/cache';
import BookDetailClient from './book-detail-client';
import { booksDb } from '@/lib/books-server';
import { booksPublicDb, releaseExpiredBookHolds } from '@/lib/books-server';
import {
  BOOK_CARD_COLUMNS,
  BOOK_KEYWORDS,
  BOOK_PUBLIC_COLUMNS,
  bookPhotoUrl,
  escapeJsonLd,
  getBookCategoryByName,
  type PublicBook,
} from '@/lib/books';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

const BASE_URL = 'https://bufaisal.ae';

interface Props {
  params: { slug: string };
}

// Fresh read on every request — never Next's data cache (see booksPublicDb).
function anon() {
  noStore();
  return booksPublicDb();
}

const getBook = cache(async (slug: string): Promise<PublicBook | null> => {
  const supabase = anon();
  if (!supabase || !/^[a-z0-9-]{1,90}$/.test(slug)) return null;
  const { data } = await supabase
    .from('book_items')
    .select(BOOK_PUBLIC_COLUMNS)
    .eq('published_slug', slug)
    .eq('status', 'published')
    .maybeSingle();
  return (data as unknown as PublicBook) ?? null;
});

/**
 * A held / sold / removed copy keeps its URL (shared links, Instagram posts, Google)
 * and shows "No longer available" + similar books instead of a 404. anon RLS
 * only returns published rows, so this read uses the service-role client
 * and selects only the public columns.
 */
type GoneBook = PublicBook & { status: 'held' | 'sold' | 'archived' };
const getGoneBook = cache(async (slug: string): Promise<GoneBook | null> => {
  if (!/^[a-z0-9-]{1,90}$/.test(slug)) return null;
  const { data } = await booksDb()
    .from('book_items')
    .select(`${BOOK_PUBLIC_COLUMNS}, status`)
    .eq('published_slug', slug)
    .in('status', ['held', 'sold', 'archived'])
    .maybeSingle();
  return (data as unknown as GoneBook) ?? null;
});

/**
 * Book + Product JSON-LD (Merchant Center pulls books from this). Book for
 * the bibliographic facts, Product/Offer for price + availability. GTIN-13
 * of a book is its ISBN-13. Brand = publisher, else author (Google wants a
 * brand or GTIN; we send both when we have them).
 */
function buildBookSchema(book: PublicBook, inStock: boolean): Record<string, unknown> {
  const url = `${BASE_URL}/books/${book.published_slug}`;
  const images = [book.worker_photo_front_url, book.worker_photo_back_url, book.worker_photo_3_url]
    .map((u) => bookPhotoUrl(u, 1200))
    .filter((u): u is string => !!u);
  const brand = book.published_publisher ?? book.published_author;
  return {
    '@context': 'https://schema.org',
    '@type': ['Book', 'Product'],
    '@id': url,
    name: book.published_title,
    url,
    image: images,
    description: book.published_summary ?? undefined,
    sku: book.id,
    ...(brand && { brand: { '@type': 'Brand', name: brand } }),
    ...(book.published_author && { author: { '@type': 'Person', name: book.published_author } }),
    ...(book.published_isbn_13 && { isbn: book.published_isbn_13, gtin13: book.published_isbn_13 }),
    ...(book.published_page_count && { numberOfPages: book.published_page_count }),
    ...(book.published_language && { inLanguage: book.published_language }),
    ...(book.published_publisher && { publisher: { '@type': 'Organization', name: book.published_publisher } }),
    ...(book.published_published_date && { datePublished: book.published_published_date }),
    ...(book.published_format && {
      bookFormat: /hard/i.test(book.published_format) ? 'https://schema.org/Hardcover' : 'https://schema.org/Paperback',
    }),
    ...(book.published_category && { category: book.published_category }),
    ...(book.published_categories?.length && { genre: book.published_categories }),
    offers: {
      '@type': 'Offer',
      url,
      price: book.published_price_aed,
      priceCurrency: 'AED',
      // Held (reserved in a 12h order) and sold copies are out of stock.
      availability: inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      itemCondition: book.published_condition_grade === 'New' ? 'https://schema.org/NewCondition' : 'https://schema.org/UsedCondition',
      seller: { '@type': 'Organization', name: 'Bufaisal', legalName: 'Bu Faisal General Trading LLC' },
    },
  };
}

async function getRelated(book: PublicBook): Promise<{ byAuthor: PublicBook[]; inCategory: PublicBook[] }> {
  const supabase = anon();
  if (!supabase) return { byAuthor: [], inCategory: [] };
  const cats = book.published_categories?.length
    ? book.published_categories
    : book.published_category
      ? [book.published_category]
      : [];
  const [a, c] = await Promise.all([
    book.published_author
      ? supabase
          .from('book_items')
          .select(BOOK_CARD_COLUMNS)
          .eq('status', 'published')
          .eq('published_author', book.published_author)
          .neq('id', book.id)
          .order('published_at', { ascending: false })
          .limit(8)
      : Promise.resolve({ data: [] }),
    // "You might also like": any book sharing at least one category.
    cats.length
      ? supabase
          .from('book_items')
          .select(BOOK_CARD_COLUMNS)
          .eq('status', 'published')
          .overlaps('published_categories', cats)
          .neq('id', book.id)
          .order('published_at', { ascending: false })
          .limit(24)
      : Promise.resolve({ data: [] }),
  ]);
  const byAuthor = (a.data ?? []) as unknown as PublicBook[];
  const authorIds = new Set(byAuthor.map((b) => b.id));
  // Most categories in common first, then newest (stable sort keeps recency).
  const shared = (b: PublicBook) => (b.published_categories ?? []).filter((x) => cats.includes(x)).length;
  const inCategory = ((c.data ?? []) as unknown as PublicBook[])
    .filter((b) => !authorIds.has(b.id))
    .sort((x, y) => shared(y) - shared(x))
    .slice(0, 12);
  return { byAuthor, inCategory };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const book = await getBook(params.slug);
  if (!book) {
    const gone = await getGoneBook(params.slug);
    if (gone?.status === 'held') {
      // Reserved for up to 12h — usually comes back. Keep it indexed (with
      // OutOfStock in the schema) rather than flapping noindex on and off.
      return {
        title: { absolute: gone.published_seo_title ?? `${gone.published_title} | Bufaisal Books` },
        description: gone.published_meta_description ?? undefined,
        alternates: { canonical: `${BASE_URL}/books/${gone.published_slug}` },
      };
    }
    return {
      title: gone ? `${gone.published_title} — no longer available | Bufaisal Books` : 'Book not found | Bufaisal Books',
      robots: { index: false, follow: true },
    };
  }

  const url = `${BASE_URL}/books/${book.published_slug}`;
  const title = book.published_seo_title ?? `${book.published_title} | Bufaisal Books`;
  const description = book.published_meta_description ?? undefined;
  const image = bookPhotoUrl(book.worker_photo_front_url, 1200);

  return {
    title: { absolute: title },
    description,
    keywords: [book.published_title, book.published_author, ...BOOK_KEYWORDS].filter((k): k is string => !!k),
    alternates: { canonical: url },
    openGraph: {
      title,
      description,
      url,
      type: 'website',
      images: image ? [{ url: image, alt: book.published_title ?? 'Book cover' }] : undefined,
    },
    twitter: { card: 'summary_large_image', title, description, images: image ? [image] : undefined },
  };
}

export default async function BookPage({ params }: Props) {
  await releaseExpiredBookHolds();
  const book = await getBook(params.slug);
  if (!book) {
    const gone = await getGoneBook(params.slug);
    if (!gone) notFound();
    const related = await getRelated(gone);
    return (
      <>
        {/* OutOfStock so Google / Merchant Center drop the offer, not just the page. */}
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: escapeJsonLd(buildBookSchema(gone, false)) }} />
        <BookDetailClient book={gone} byAuthor={related.byAuthor} inCategory={related.inCategory} unavailable />
      </>
    );
  }
  const related = await getRelated(book);

  const schema = buildBookSchema(book, true);
  const cat = getBookCategoryByName(book.published_category);

  const breadcrumb = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: BASE_URL },
      { '@type': 'ListItem', position: 2, name: 'Books', item: `${BASE_URL}/books` },
      ...(cat
        ? [{ '@type': 'ListItem', position: 3, name: cat.name, item: `${BASE_URL}/books?category=${cat.slug}` }]
        : []),
      { '@type': 'ListItem', position: cat ? 4 : 3, name: book.published_title },
    ],
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: escapeJsonLd(schema) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: escapeJsonLd(breadcrumb) }} />
      <BookDetailClient book={book} byAuthor={related.byAuthor} inCategory={related.inCategory} />
    </>
  );
}
