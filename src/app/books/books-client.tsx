'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { BookOpen, Search, Truck, Camera, ShieldCheck } from 'lucide-react';
import { useLang } from '@/lib/lang';
import { BOOKS_PAGE_SIZE, BOOK_CATEGORIES, getBookCategoryBySlug, type PublicBook } from '@/lib/books';

interface Props {
  books: PublicBook[];
  total: number;
  page: number;
  activeCategory: string | null;
  query: string;
}

function hrefFor(params: { category?: string | null; q?: string; page?: number }): string {
  const sp = new URLSearchParams();
  if (params.category) sp.set('category', params.category);
  if (params.q) sp.set('q', params.q);
  if (params.page && params.page > 1) sp.set('page', String(params.page));
  const s = sp.toString();
  return s ? `/books?${s}` : '/books';
}

export default function BooksClient({ books, total, page, activeCategory, query }: Props) {
  const { t, isAr } = useLang();
  const router = useRouter();
  const [search, setSearch] = useState(query);
  const cat = getBookCategoryBySlug(activeCategory);
  const hasMore = books.length < total && page * BOOKS_PAGE_SIZE < total;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    router.push(hrefFor({ category: activeCategory, q: search.trim() }));
  };

  return (
    <div className="pt-24 pb-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Hero */}
        <div className="mb-6">
          <h1 className="font-heading text-3xl md:text-4xl flex items-center gap-2">
            <BookOpen className="text-yellow" />
            {cat ? (isAr ? cat.nameAr : `${cat.name} ${t('Books', 'كتب')}`) : t('Used Books', 'كتب مستعملة')}
          </h1>
          <p className="text-gray-600 mt-2">
            {t(
              'Real photos of every copy. Honest condition. Delivery across the UAE from Ajman.',
              'صور حقيقية لكل نسخة. حالة واضحة. توصيل لكل الإمارات من عجمان.'
            )}
          </p>
          <div className="flex flex-wrap gap-4 mt-3 text-xs text-gray-600">
            <span className="inline-flex items-center gap-1"><Camera size={14} /> {t('Photos of the actual copy', 'صور النسخة الفعلية')}</span>
            <span className="inline-flex items-center gap-1"><ShieldCheck size={14} /> {t('Shop since 2009', 'منذ 2009')}</span>
            <span className="inline-flex items-center gap-1"><Truck size={14} /> {t('UAE delivery · pickup in Ajman', 'توصيل داخل الإمارات · استلام من عجمان')}</span>
          </div>
        </div>

        {/* Search */}
        <form onSubmit={submit} className="relative mb-4" role="search">
          <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('Search title, author or ISBN', 'ابحث بالعنوان أو المؤلف أو ISBN')}
            className="w-full pl-10 pr-24 py-3 rounded-xl border border-gray-300 focus:outline-none focus:ring-2 focus:ring-yellow"
            enterKeyHint="search"
          />
          <button type="submit" className="absolute right-1.5 top-1/2 -translate-y-1/2 px-4 py-2 rounded-lg bg-black text-yellow text-sm font-bold">
            {t('Search', 'بحث')}
          </button>
        </form>

        {/* Categories */}
        <div className="flex gap-2 overflow-x-auto hide-scrollbar pb-2 mb-6">
          <Link
            href={hrefFor({ q: query })}
            className={`px-4 py-2 rounded-full text-sm font-bold whitespace-nowrap border ${!activeCategory ? 'bg-yellow border-yellow' : 'border-gray-300 text-gray-700'}`}
          >
            {t('All', 'الكل')}
          </Link>
          {BOOK_CATEGORIES.map((c) => (
            <Link
              key={c.slug}
              href={hrefFor({ category: c.slug, q: query })}
              className={`px-4 py-2 rounded-full text-sm font-bold whitespace-nowrap border ${activeCategory === c.slug ? 'bg-yellow border-yellow' : 'border-gray-300 text-gray-700'}`}
            >
              {isAr ? c.nameAr : c.name}
            </Link>
          ))}
        </div>

        {query && (
          <p className="text-sm text-gray-600 mb-4">
            {total} {t('results for', 'نتيجة لـ')} “{query}” ·{' '}
            <Link href={hrefFor({ category: activeCategory })} className="underline">{t('clear', 'مسح')}</Link>
          </p>
        )}

        {books.length === 0 ? (
          <div className="text-center py-20 text-gray-500">
            <p>{t('No books here yet. New books are added every day.', 'لا توجد كتب هنا بعد. نضيف كتباً جديدة كل يوم.')}</p>
            {(query || activeCategory) && (
              <Link href="/books" className="inline-block mt-4 px-4 py-2 rounded-lg bg-black text-yellow font-bold">
                {t('See all books', 'كل الكتب')}
              </Link>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
            {books.map((b, i) => (
              <Link key={b.id} href={`/books/${b.published_slug}`} className="group block">
                <div className="relative aspect-[3/4] rounded-lg overflow-hidden bg-gray-100">
                  {b.worker_photo_front_url && (
                    <Image
                      src={b.worker_photo_front_url}
                      alt={`${b.published_title ?? 'Book'}${b.published_author ? ` by ${b.published_author}` : ''}`}
                      fill
                      className="object-cover group-hover:scale-[1.02] transition-transform"
                      sizes="(max-width: 639px) calc(50vw - 24px), (max-width: 1023px) calc(33.4vw - 27px), (max-width: 1279px) calc(25vw - 28px), 230px"
                      priority={i < 4}
                    />
                  )}
                  {b.published_condition_grade && (
                    <span className="absolute top-2 left-2 bg-white/90 text-[11px] font-bold px-2 py-0.5 rounded">
                      {b.published_condition_grade}
                    </span>
                  )}
                </div>
                <p className="mt-2 font-bold text-sm leading-snug line-clamp-2">{b.published_title}</p>
                {b.published_author && <p className="text-xs text-gray-500 line-clamp-1">{b.published_author}</p>}
                <p className="mt-1 font-heading text-base">AED {b.published_price_aed}</p>
              </Link>
            ))}
          </div>
        )}

        {hasMore && (
          <div className="text-center mt-10">
            <Link
              href={hrefFor({ category: activeCategory, q: query, page: page + 1 })}
              scroll={false}
              replace
              className="inline-block px-6 py-3 rounded-lg bg-black text-yellow font-bold"
            >
              {t('Load more books', 'المزيد من الكتب')}
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
