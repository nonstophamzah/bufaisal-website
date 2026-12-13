'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { MessageCircle, Search, SlidersHorizontal, X } from 'lucide-react';
import { useLang } from '@/lib/lang';
import BookCard from './book-card';
import {
  BOOKS_INSTAGRAM_HANDLE,
  BOOKS_INSTAGRAM_URL,
  BOOKS_PAGE_SIZE,
  BOOKS_WHATSAPP_NUMBER,
  BOOK_CATEGORIES,
  BOOK_GRADES,
  bookGradeLabel,
  BOOK_LANGUAGE_FILTERS,
  BOOK_ORDER_MARKER,
  BOOK_PRICE_FILTERS,
  BOOK_SORTS,
  booksHref,
  getBookCategoryBySlug,
  type BookFilters,
  type PublicBook,
} from '@/lib/books';

export interface Shelf {
  id: string;
  en: string;
  ar: string;
  href: string;
  books: PublicBook[];
}

interface Props {
  books: PublicBook[];
  total: number;
  page: number;
  filters: BookFilters;
  counts: Record<string, number>;
  shelves: Shelf[];
}

function askForBookUrl(title: string): string {
  const text = `${BOOK_ORDER_MARKER}\nHi! Do you have this book?\n📖 ${title}`;
  return `https://api.whatsapp.com/send?phone=${BOOKS_WHATSAPP_NUMBER}&text=${encodeURIComponent(text)}`;
}

export default function BooksClient({ books, total, page, filters, counts, shelves }: Props) {
  const { t, isAr } = useLang();
  const router = useRouter();
  const [search, setSearch] = useState(filters.q);
  const [showFilters, setShowFilters] = useState(false);
  const cat = getBookCategoryBySlug(filters.category);
  const hasMore = books.length < total && page * BOOKS_PAGE_SIZE < total;
  const activeFilterCount = [filters.price, filters.cond, filters.lang].filter(Boolean).length;
  const debounce = useRef<ReturnType<typeof setTimeout>>();

  // Keep the box in sync when the URL changes (back/forward, chip links).
  useEffect(() => setSearch(filters.q), [filters.q]);

  // Live search: results update after 2+ characters, 350ms after typing stops.
  const onSearchChange = (value: string) => {
    setSearch(value);
    clearTimeout(debounce.current);
    const term = value.trim();
    if (term.length === 1) return;
    if (term === filters.q) return;
    debounce.current = setTimeout(() => {
      router.replace(booksHref({ ...filters, q: term }), { scroll: false });
    }, 350);
  };

  const go = (patch: Partial<BookFilters>) => router.push(booksHref({ ...filters, ...patch }), { scroll: false });

  const visibleCategories = BOOK_CATEGORIES.filter((c) => (counts[c.slug] ?? 0) > 0);
  // Distinct live books (a multi-category book counts once).
  const allCount = counts.__all ?? 0;

  const Chip = ({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) => (
    <button
      onClick={onClick}
      className={`px-3 py-1.5 rounded-full text-sm font-bold border whitespace-nowrap ${active ? 'bg-yellow border-yellow' : 'border-gray-300 text-gray-700'}`}
    >
      {children}
    </button>
  );

  return (
    <div className="pt-5 pb-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Hero — short on mobile so search + first books are above the fold */}
        <h1 className="font-heading text-2xl md:text-4xl">
          {cat ? (isAr ? cat.nameAr : `Used ${cat.name}`) : t('Used Books', 'كتب مستعملة')}
        </h1>
        <p className="text-sm text-gray-600 mt-1">
          {t('Delivery across the UAE · Pickup in Ajman', 'توصيل لكل الإمارات · استلام من عجمان')} ·{' '}
          <a href={BOOKS_INSTAGRAM_URL} target="_blank" rel="noopener noreferrer" className="font-bold text-black underline">
            {BOOKS_INSTAGRAM_HANDLE}
          </a>
        </p>

        {/* Search */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            clearTimeout(debounce.current);
            router.push(booksHref({ ...filters, q: search.trim() }));
          }}
          className="relative mt-4 mb-3"
          role="search"
        >
          <Search size={18} className="absolute start-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={t('Search title, author or ISBN', 'ابحث بالعنوان أو المؤلف أو ISBN')}
            className="w-full ps-10 pe-10 py-3 rounded-xl border border-gray-300 focus:outline-none focus:ring-2 focus:ring-yellow"
            enterKeyHint="search"
            type="search"
          />
          {search && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                go({ q: '' });
              }}
              className="absolute end-3 top-1/2 -translate-y-1/2 text-gray-400"
              aria-label={t('Clear search', 'مسح البحث')}
            >
              <X size={18} />
            </button>
          )}
        </form>

        {/* Category chips — one scrollable row, counts, empty ones hidden */}
        <div className="flex gap-2 overflow-x-auto hide-scrollbar pb-2 -mx-4 px-4">
          <Link
            href={booksHref({ ...filters, category: null })}
            className={`px-3 py-1.5 rounded-full text-sm font-bold whitespace-nowrap border ${!cat ? 'bg-yellow border-yellow' : 'border-gray-300 text-gray-700'}`}
          >
            {t('All', 'الكل')} <span className="font-normal text-gray-600">{allCount}</span>
          </Link>
          {visibleCategories.map((c) => (
            <Link
              key={c.slug}
              href={booksHref({ ...filters, category: c.slug })}
              className={`px-3 py-1.5 rounded-full text-sm font-bold whitespace-nowrap border ${filters.category === c.slug ? 'bg-yellow border-yellow' : 'border-gray-300 text-gray-700'}`}
            >
              {isAr ? c.nameAr : c.name} <span className="font-normal text-gray-600">{counts[c.slug]}</span>
            </Link>
          ))}
        </div>

        {/* Shelves — landing page only */}
        {shelves.map((s) => (
          <section key={s.id} className="mt-6">
            <div className="flex items-baseline justify-between mb-2">
              <h2 className="font-heading text-lg">{isAr ? s.ar : s.en}</h2>
              {s.id !== 'new' && (
                <Link href={s.href} className="text-sm underline">{t('See all', 'عرض الكل')}</Link>
              )}
            </div>
            <div className="flex gap-3 overflow-x-auto hide-scrollbar pb-2 -mx-4 px-4">
              {s.books.map((b) => (
                <div key={b.id} className="w-36 shrink-0">
                  <BookCard book={b} sizes="144px" />
                </div>
              ))}
            </div>
          </section>
        ))}

        {/* Results bar: count · filters · sort */}
        <div className="flex items-center justify-between gap-3 mt-8 mb-4">
          <p className="text-sm text-gray-600">
            <b className="text-black">{total}</b> {t('books', 'كتاب')}
            {filters.q && (
              <>
                {' '}{t('for', 'لـ')} “{filters.q}”
              </>
            )}
          </p>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowFilters((v) => !v)}
              className="inline-flex items-center gap-1 text-sm font-bold border border-gray-300 rounded-lg px-3 py-1.5"
            >
              <SlidersHorizontal size={14} /> {t('Filter', 'تصفية')}
              {activeFilterCount > 0 && <span className="bg-black text-yellow rounded-full px-1.5 text-xs">{activeFilterCount}</span>}
            </button>
            <select
              value={filters.sort}
              onChange={(e) => go({ sort: e.target.value as BookFilters['sort'] })}
              className="text-sm border border-gray-300 rounded-lg px-2 py-1.5 bg-white"
              aria-label={t('Sort', 'ترتيب')}
            >
              {BOOK_SORTS.map((s) => (
                <option key={s.id} value={s.id}>{isAr ? s.ar : s.en}</option>
              ))}
            </select>
          </div>
        </div>

        {showFilters && (
          <div className="mb-6 p-4 rounded-xl border border-gray-200 space-y-4">
            <div>
              <p className="text-xs font-bold uppercase text-gray-500 mb-2">{t('Price', 'السعر')}</p>
              <div className="flex flex-wrap gap-2">
                {BOOK_PRICE_FILTERS.map((p) => (
                  <Chip key={p} active={filters.price === p} onClick={() => go({ price: filters.price === p ? null : p })}>
                    AED {p}{p === '25' ? '+' : ''}
                  </Chip>
                ))}
              </div>
            </div>
            <div>
              <p className="text-xs font-bold uppercase text-gray-500 mb-2">{t('Condition', 'الحالة')}</p>
              <div className="flex flex-wrap gap-2">
                {BOOK_GRADES.map((g) => (
                  <Chip key={g} active={filters.cond === g} onClick={() => go({ cond: filters.cond === g ? null : g })}>
                    {bookGradeLabel(g)}
                  </Chip>
                ))}
              </div>
            </div>
            <div>
              <p className="text-xs font-bold uppercase text-gray-500 mb-2">{t('Language', 'اللغة')}</p>
              <div className="flex flex-wrap gap-2">
                {BOOK_LANGUAGE_FILTERS.map((l) => (
                  <Chip key={l.id} active={filters.lang === l.id} onClick={() => go({ lang: filters.lang === l.id ? null : l.id })}>
                    {isAr ? l.ar : l.en}
                  </Chip>
                ))}
              </div>
            </div>
            {activeFilterCount > 0 && (
              <button onClick={() => go({ price: null, cond: null, lang: null })} className="text-sm underline">
                {t('Clear filters', 'مسح التصفية')}
              </button>
            )}
          </div>
        )}

        {books.length === 0 ? (
          <div className="text-center py-16 text-gray-600 space-y-4">
            {filters.q ? (
              <>
                <p>{t(`No results for “${filters.q}”.`, `لا توجد نتائج لـ “${filters.q}”.`)}</p>
                <a
                  href={askForBookUrl(filters.q)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#25D366] text-white font-bold"
                >
                  <MessageCircle size={18} /> {t('Ask us for this book', 'اسألنا عن هذا الكتاب')}
                </a>
              </>
            ) : (
              <>
                <p>{t('New books added daily.', 'نضيف كتباً جديدة كل يوم.')}</p>
                <a href={BOOKS_INSTAGRAM_URL} target="_blank" rel="noopener noreferrer" className="inline-block font-bold underline">
                  {t('Follow us on Instagram', 'تابعنا على إنستغرام')}
                </a>
              </>
            )}
            {(filters.category || activeFilterCount > 0) && (
              <div>
                <Link href="/books" className="inline-block px-4 py-2 rounded-lg bg-black text-yellow font-bold">
                  {t('See all books', 'كل الكتب')}
                </Link>
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-x-4 gap-y-6">
            {books.map((b, i) => (
              <BookCard key={b.id} book={b} priority={i < 4} />
            ))}
          </div>
        )}

        {hasMore && (
          <div className="text-center mt-10">
            <Link
              href={booksHref({ ...filters, page: page + 1 })}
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
