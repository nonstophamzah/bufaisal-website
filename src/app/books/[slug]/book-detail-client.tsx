'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowLeft, Camera, MessageCircle, Truck } from 'lucide-react';
import { useLang } from '@/lib/lang';
import { getRefCode } from '@/lib/attribution';
import { trackViewContent, trackWhatsAppClick } from '@/lib/fbpixel';
import { buildBookWhatsAppUrl, getBookCategoryByName, type PublicBook } from '@/lib/books';

interface Props {
  book: PublicBook;
  byAuthor: PublicBook[];
  inCategory: PublicBook[];
}

const CONDITION_TEXT: Record<string, { en: string; ar: string }> = {
  Excellent: { en: 'Looks almost new. No marks, tight spine.', ar: 'تبدو شبه جديدة. بدون علامات.' },
  Good: { en: 'Normal light wear from reading. All pages clean and complete.', ar: 'آثار قراءة خفيفة. كل الصفحات سليمة.' },
  Fair: { en: 'Visible wear (cover, spine or page edges). Fully readable.', ar: 'آثار استعمال واضحة. قابلة للقراءة بالكامل.' },
};

export default function BookDetailClient({ book, byAuthor, inCategory }: Props) {
  const { t, isAr } = useLang();
  const [active, setActive] = useState(0);
  const cat = getBookCategoryByName(book.published_category);

  const photos = [book.worker_photo_front_url, book.worker_photo_back_url, book.worker_photo_3_url].filter(
    (u): u is string => !!u
  );

  useEffect(() => {
    trackViewContent({
      id: book.id,
      item_name: book.published_title ?? 'Book',
      category: `Books / ${book.published_category ?? ''}`,
      sale_price: book.published_price_aed ?? 0,
    });
  }, [book]);

  const onWhatsApp = (e: React.MouseEvent<HTMLAnchorElement>) => {
    // Swap in the first-touch source code at click time (cookie is
    // client-only; the SSR href carries none) — same as /item/[id].
    e.currentTarget.href = buildBookWhatsAppUrl(book, getRefCode());
    trackWhatsAppClick({ id: book.id, item_name: book.published_title ?? 'Book', sale_price: book.published_price_aed ?? 0 });
  };

  const details: Array<[string, string | number | null | undefined]> = [
    [t('Author', 'المؤلف'), book.published_author],
    [t('Format', 'الغلاف'), book.published_format],
    [t('Published', 'سنة النشر'), book.published_published_date],
    [t('Publisher', 'الناشر'), book.published_publisher],
    [t('Language', 'اللغة'), book.published_language],
    [t('Pages', 'عدد الصفحات'), book.published_page_count],
    [
      t('Series', 'السلسلة'),
      book.published_series_name
        ? `${book.published_series_name}${book.published_series_number ? ` #${book.published_series_number}` : ''}`
        : null,
    ],
    [t('Reading age', 'العمر'), book.published_reading_age],
    ['ISBN-13', book.published_isbn_13],
    ['ISBN-10', book.published_isbn_10],
    [t('Category', 'التصنيف'), cat ? (isAr ? cat.nameAr : cat.name) : book.published_category],
  ];

  const condition = book.published_condition_grade ?? '';
  const condText = CONDITION_TEXT[condition];
  const waHref = buildBookWhatsAppUrl(book);

  return (
    <div className="pt-24 pb-28 md:pb-16">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        <Link href={cat ? `/books?category=${cat.slug}` : '/books'} className="inline-flex items-center gap-1 text-sm text-muted hover:text-black mb-6">
          <ArrowLeft size={16} /> {t('Back to books', 'العودة للكتب')}
        </Link>

        <div className="grid lg:grid-cols-2 gap-8 lg:gap-12">
          {/* Photos of THIS copy */}
          <div>
            <div className="relative aspect-[3/4] max-h-[620px] mx-auto bg-gray-50 rounded-xl overflow-hidden">
              {photos[active] && (
                <Image
                  src={photos[active]}
                  alt={`${book.published_title ?? 'Book'} — ${active === 0 ? 'front cover' : active === 1 ? 'back cover' : 'detail'}`}
                  fill
                  className="object-contain"
                  sizes="(max-width: 639px) calc(100vw - 32px), (max-width: 1023px) calc(100vw - 48px), 520px"
                  priority
                />
              )}
            </div>
            {photos.length > 1 && (
              <div className="flex gap-2 mt-3 justify-center">
                {photos.map((p, i) => (
                  <button
                    key={p}
                    onClick={() => setActive(i)}
                    className={`relative w-16 h-20 rounded-md overflow-hidden border-2 ${i === active ? 'border-yellow' : 'border-transparent'}`}
                    aria-label={`Photo ${i + 1}`}
                  >
                    <Image src={p} alt="" fill className="object-cover" sizes="64px" />
                  </button>
                ))}
              </div>
            )}
            <p className="text-xs text-gray-500 mt-2 text-center inline-flex items-center gap-1 w-full justify-center">
              <Camera size={12} /> {t('These are photos of the exact copy you will get.', 'هذه صور النسخة نفسها التي ستستلمها.')}
            </p>
          </div>

          {/* Buy box + details */}
          <div>
            {cat && (
              <Link href={`/books?category=${cat.slug}`} className="text-xs font-bold uppercase tracking-wide text-gray-500">
                {isAr ? cat.nameAr : cat.name}
              </Link>
            )}
            <h1 className="font-heading text-2xl md:text-3xl mt-1 normal-case">{book.published_title}</h1>
            {book.published_subtitle && <p className="text-gray-600 mt-1">{book.published_subtitle}</p>}
            {book.published_author && (
              <p className="mt-2">
                {t('by', 'تأليف')}{' '}
                <Link href={`/books?q=${encodeURIComponent(book.published_author)}`} className="font-bold underline">
                  {book.published_author}
                </Link>
              </p>
            )}
            {book.published_format && (
              <p className="text-sm text-gray-600 mt-1">
                {book.published_format}
                {book.published_published_date ? ` · ${book.published_published_date}` : ''}
              </p>
            )}

            <div className="mt-5 p-4 rounded-xl border border-gray-200">
              <p className="font-heading text-3xl">AED {book.published_price_aed}</p>
              {condition && (
                <p className="mt-2 text-sm">
                  <span className="font-bold">{t('Condition', 'الحالة')}: {condition}</span>
                  {condText && <span className="text-gray-600"> — {isAr ? condText.ar : condText.en}</span>}
                </p>
              )}
              <p className="mt-2 text-sm text-gray-600 inline-flex items-center gap-1">
                <Truck size={14} /> {t('Delivery across the UAE, or pick up in Ajman.', 'توصيل لكل الإمارات أو استلام من عجمان.')}
              </p>
              <a
                href={waHref}
                onClick={onWhatsApp}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-4 hidden md:flex items-center justify-center gap-2 w-full py-3 rounded-lg bg-[#25D366] text-white font-bold"
              >
                <MessageCircle size={18} /> {t('Order on WhatsApp', 'اطلب عبر واتساب')}
              </a>
            </div>

            {book.published_summary && (
              <section className="mt-6">
                <h2 className="font-heading text-lg mb-2">{t('About this book', 'عن الكتاب')}</h2>
                <div className="text-gray-800 leading-relaxed space-y-3">
                  {book.published_summary.split(/\n{2,}/).map((p, i) => (
                    <p key={i}>{p}</p>
                  ))}
                </div>
              </section>
            )}

            <section className="mt-6">
              <h2 className="font-heading text-lg mb-2">{t('Book details', 'تفاصيل الكتاب')}</h2>
              <table className="w-full text-sm">
                <tbody>
                  {details
                    .filter(([, v]) => v !== null && v !== undefined && v !== '')
                    .map(([k, v]) => (
                      <tr key={k} className="border-b border-gray-100">
                        <th className="text-left font-normal text-gray-500 py-2 pr-4 w-36 align-top">{k}</th>
                        <td className="py-2">{v}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </section>
          </div>
        </div>

        <Shelf title={t(`More by ${book.published_author ?? ''}`, `المزيد من ${book.published_author ?? ''}`)} books={byAuthor} />
        <Shelf title={t('More in this category', 'المزيد من هذا التصنيف')} books={inCategory} />
      </div>

      {/* Mobile sticky order bar */}
      <div className="md:hidden fixed bottom-0 inset-x-0 bg-white border-t border-gray-200 p-3 flex items-center gap-3 z-40">
        <p className="font-heading text-xl whitespace-nowrap">AED {book.published_price_aed}</p>
        <a
          href={waHref}
          onClick={onWhatsApp}
          target="_blank"
          rel="noopener noreferrer"
          className="flex-1 flex items-center justify-center gap-2 py-3 rounded-lg bg-[#25D366] text-white font-bold"
        >
          <MessageCircle size={18} /> {t('Order on WhatsApp', 'اطلب عبر واتساب')}
        </a>
      </div>
    </div>
  );
}

function Shelf({ title, books }: { title: string; books: PublicBook[] }) {
  if (books.length === 0) return null;
  return (
    <section className="mt-12">
      <h2 className="font-heading text-lg mb-3">{title}</h2>
      <div className="flex gap-4 overflow-x-auto hide-scrollbar pb-2">
        {books.map((b) => (
          <Link key={b.id} href={`/books/${b.published_slug}`} className="w-32 shrink-0">
            <div className="relative aspect-[3/4] rounded-md overflow-hidden bg-gray-100">
              {b.worker_photo_front_url && (
                <Image src={b.worker_photo_front_url} alt={b.published_title ?? 'Book'} fill className="object-cover" sizes="128px" />
              )}
            </div>
            <p className="mt-1 text-xs font-bold line-clamp-2">{b.published_title}</p>
            <p className="text-xs">AED {b.published_price_aed}</p>
          </Link>
        ))}
      </div>
    </section>
  );
}
