'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import Lightbox from 'yet-another-react-lightbox';
import Zoom from 'yet-another-react-lightbox/plugins/zoom';
import 'yet-another-react-lightbox/styles.css';
import { ArrowLeft, Camera, Check, ShoppingBag, Truck } from 'lucide-react';
import { useLang } from '@/lib/lang';
import { trackViewContent } from '@/lib/fbpixel';
import { useBookCart } from '@/lib/book-cart';
import { bookGradeLabel, bookPhotoUrl, getBookCategoryByName, type PublicBook } from '@/lib/books';
import BookCard from '../book-card';
import { trackAddToCartBook } from '../book-tracking';

interface Props {
  book: PublicBook;
  byAuthor: PublicBook[];
  inCategory: PublicBook[];
  /** Sold or removed: show "No longer available" + similar books. */
  unavailable?: boolean;
}

const CONDITION_GUIDE: Array<{ grade: string; en: string; ar: string }> = [
  { grade: 'New', en: 'New / sealed — never read', ar: 'جديد / مغلف — لم يُقرأ' },
  { grade: 'Excellent', en: 'Almost new', ar: 'شبه جديد' },
  { grade: 'Good', en: 'Normal reading wear', ar: 'آثار قراءة عادية' },
  { grade: 'Fair', en: 'Visible wear, fully readable', ar: 'آثار واضحة، قابل للقراءة بالكامل' },
];

const SUMMARY_CLAMP = 420; // characters before "Read more"

export default function BookDetailClient({ book, byAuthor, inCategory, unavailable = false }: Props) {
  const { t, isAr } = useLang();
  const cart = useBookCart();
  const inCart = cart.has(book.id);
  const [active, setActive] = useState(0);
  const [zoomOpen, setZoomOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const cat = getBookCategoryByName(book.published_category);

  const photos = [book.worker_photo_front_url, book.worker_photo_back_url, book.worker_photo_3_url].filter(
    (u): u is string => !!u
  );

  useEffect(() => {
    if (unavailable) return;
    trackViewContent({
      id: book.id,
      item_name: book.published_title ?? 'Book',
      category: `Books / ${book.published_category ?? ''}`,
      sale_price: book.published_price_aed ?? 0,
    });
  }, [book, unavailable]);

  const addToCart = () => {
    if (inCart) return cart.setDrawerOpen(true);
    cart.add(book);
    trackAddToCartBook(book);
    cart.setDrawerOpen(true);
  };


  const details: Array<[string, string | number | null | undefined]> = [
    [t('Author', 'المؤلف'), book.published_author],
    [
      t('Categories', 'التصنيفات'),
      (book.published_categories?.length ? book.published_categories : [book.published_category])
        .filter((c): c is string => !!c)
        .map((c) => {
          const k = getBookCategoryByName(c);
          return k ? (isAr ? k.nameAr : k.name) : c;
        })
        .join(' · '),
    ],
    [t('Language', 'اللغة'), book.published_language],
    [t('Format', 'الغلاف'), book.published_format],
    [t('Pages', 'عدد الصفحات'), book.published_page_count],
    [t('Published', 'سنة النشر'), book.published_published_date],
    [t('Publisher', 'الناشر'), book.published_publisher],
    [
      t('Series', 'السلسلة'),
      book.published_series_name
        ? `${book.published_series_name}${book.published_series_number ? ` #${book.published_series_number}` : ''}`
        : null,
    ],
    [t('Reading age', 'العمر'), book.published_reading_age],
    ['ISBN-13', book.published_isbn_13],
    ['ISBN-10', book.published_isbn_10],
  ];

  const summary = book.published_summary ?? '';
  const longSummary = summary.length > SUMMARY_CLAMP;
  const shownSummary = !longSummary || expanded ? summary : `${summary.slice(0, SUMMARY_CLAMP).replace(/\s+\S*$/, '')}…`;

  if (unavailable) {
    const similar = [...byAuthor, ...inCategory].slice(0, 10);
    return (
      <div className="pt-5 pb-16">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex gap-4 items-center p-4 rounded-xl border border-gray-200 bg-gray-50">
            {photos[0] && (
              <div className="relative w-16 h-24 shrink-0 rounded overflow-hidden opacity-60">
                <Image src={photos[0]} alt="" fill className="object-cover" sizes="64px" />
              </div>
            )}
            <div>
              <p className="font-bold">{book.published_title}</p>
              <p className="text-red-600 font-bold text-sm mt-1">{t('No longer available', 'لم يعد متوفراً')}</p>
              <p className="text-sm text-gray-600">{t('This copy has been sold or reserved by another customer. Here are similar books.', 'تم بيع هذه النسخة أو حجزها من عميل آخر. إليك كتب مشابهة.')}</p>
            </div>
          </div>
          {similar.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-x-4 gap-y-6 mt-8">
              {similar.map((b) => (
                <BookCard key={b.id} book={b} />
              ))}
            </div>
          )}
          <div className="text-center mt-10">
            <Link href="/books" className="inline-block px-5 py-3 rounded-lg bg-black text-yellow font-bold">
              {t('See all books', 'كل الكتب')}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="pt-5 pb-28 md:pb-16">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        <Link
          href={cat ? `/books?category=${cat.slug}` : '/books'}
          className="inline-flex items-center gap-1 text-sm text-muted hover:text-black mb-4"
        >
          <ArrowLeft size={16} className="rtl:rotate-180" /> {t('Back to books', 'العودة للكتب')}
        </Link>

        <div className="grid lg:grid-cols-2 gap-8 lg:gap-12">
          {/* Photos of THIS copy — tap to zoom, swipe in the viewer */}
          <div>
            <button
              onClick={() => setZoomOpen(true)}
              className="relative block w-full aspect-[2/3] max-h-[620px] mx-auto bg-gray-50 rounded-xl overflow-hidden"
              aria-label={t('Zoom photo', 'تكبير الصورة')}
            >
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
            </button>
            {photos.length > 1 && (
              <div className="flex gap-2 mt-3 justify-center">
                {photos.map((p, i) => (
                  <button
                    key={p}
                    onClick={() => setActive(i)}
                    className={`relative w-14 h-20 rounded-md overflow-hidden border-2 ${i === active ? 'border-yellow' : 'border-transparent'}`}
                    aria-label={`${t('Photo', 'صورة')} ${i + 1}`}
                  >
                    <Image src={p} alt="" fill className="object-cover" sizes="56px" />
                  </button>
                ))}
              </div>
            )}
            <p className="text-xs text-gray-500 mt-2 inline-flex items-center gap-1 w-full justify-center">
              <Camera size={12} /> {t('Photos of the exact copy you will get. Tap to zoom.', 'صور النسخة نفسها التي ستستلمها. اضغط للتكبير.')}
            </p>
            <Lightbox
              open={zoomOpen}
              close={() => setZoomOpen(false)}
              index={active}
              on={{ view: ({ index }) => setActive(index) }}
              slides={photos.map((p) => ({ src: bookPhotoUrl(p, 1600) ?? p }))}
              plugins={[Zoom]}
              zoom={{ maxZoomPixelRatio: 3 }}
              controller={{ closeOnBackdropClick: true }}
            />
          </div>

          {/* Buy box + details */}
          <div>
            <h1 className="font-heading text-2xl md:text-3xl normal-case">{book.published_title}</h1>
            {book.published_subtitle && <p className="text-gray-600 mt-1">{book.published_subtitle}</p>}
            {book.published_author && (
              <p className="mt-2">
                {t('by', 'تأليف')}{' '}
                <Link href={`/books?q=${encodeURIComponent(book.published_author)}`} className="font-bold underline">
                  {book.published_author}
                </Link>
              </p>
            )}

            <div className="mt-4 p-4 rounded-xl border border-gray-200">
              <div className="flex items-center gap-3">
                <p className="font-heading text-3xl">AED {book.published_price_aed}</p>
                {book.published_condition_grade && (
                  <span className="text-xs font-bold px-2 py-1 rounded bg-yellow">{bookGradeLabel(book.published_condition_grade)}</span>
                )}
                {book.published_popular && (
                  <span className="text-xs font-bold px-2 py-1 rounded bg-black text-yellow">⭐ {t('Popular pick', 'الأكثر طلباً')}</span>
                )}
              </div>
              {book.worker_note && (
                <p className="mt-2 text-sm">
                  <b>{t('Note', 'ملاحظة')}:</b> {book.worker_note}
                </p>
              )}
              <p className="mt-2 text-sm text-gray-600 inline-flex items-center gap-1">
                <Truck size={14} /> {t('Delivery across the UAE · Pickup in Ajman', 'توصيل لكل الإمارات · استلام من عجمان')}
              </p>
              <div className="mt-4 hidden md:flex">
                <button
                  onClick={addToCart}
                  className={`flex-1 inline-flex items-center justify-center gap-2 py-3 rounded-lg font-bold ${inCart ? 'bg-green-50 text-green-700 border border-green-200' : 'bg-black text-yellow'}`}
                >
                  {inCart ? <Check size={18} /> : <ShoppingBag size={18} />}
                  {inCart ? t('In cart — view cart', 'في السلة — عرض السلة') : t('Add to cart', 'أضف للسلة')}
                </button>

              </div>
            </div>

            {summary && (
              <section className="mt-6">
                <h2 className="font-heading text-lg mb-2">{t('About this book', 'عن الكتاب')}</h2>
                <div className="text-gray-800 leading-relaxed space-y-3">
                  {shownSummary.split(/\n{2,}/).map((p, i) => (
                    <p key={i}>{p}</p>
                  ))}
                </div>
                {longSummary && (
                  <button onClick={() => setExpanded((v) => !v)} className="mt-2 text-sm font-bold underline">
                    {expanded ? t('Show less', 'عرض أقل') : t('Read more', 'اقرأ المزيد')}
                  </button>
                )}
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
                        <th className="text-start font-normal text-gray-500 py-2 pe-4 w-36 align-top">{k}</th>
                        <td className="py-2">{v}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </section>

            <section className="mt-6">
              <h2 className="font-heading text-lg mb-2">{t('Condition guide', 'دليل الحالة')}</h2>
              <ul className="text-sm space-y-1">
                {CONDITION_GUIDE.map((c) => (
                  <li key={c.grade} className={c.grade === book.published_condition_grade ? 'font-bold' : 'text-gray-600'}>
                    {bookGradeLabel(c.grade)} — {isAr ? c.ar : c.en}
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>

        <Shelf title={t(`More by ${book.published_author ?? ''}`, `المزيد من ${book.published_author ?? ''}`)} books={byAuthor} />
        <Shelf title={t('You might also like', 'قد يعجبك أيضاً')} books={inCategory} />
      </div>

      {/* Mobile sticky bar */}
      <div className="md:hidden fixed bottom-0 inset-x-0 bg-white border-t border-gray-200 p-3 flex items-center gap-2 z-40">
        <p className="font-heading text-xl whitespace-nowrap">AED {book.published_price_aed}</p>
        <button
          onClick={addToCart}
          className={`flex-1 inline-flex items-center justify-center gap-2 py-3 rounded-lg font-bold ${inCart ? 'bg-green-50 text-green-700 border border-green-200' : 'bg-black text-yellow'}`}
        >
          {inCart ? <Check size={18} /> : <ShoppingBag size={18} />}
          {inCart ? t('In cart', 'في السلة') : t('Add to cart', 'أضف للسلة')}
        </button>

      </div>
    </div>
  );
}

function Shelf({ title, books }: { title: string; books: PublicBook[] }) {
  if (books.length === 0) return null;
  return (
    <section className="mt-12">
      <h2 className="font-heading text-lg mb-3">{title}</h2>
      <div className="flex gap-3 overflow-x-auto hide-scrollbar pb-2 -mx-4 px-4">
        {books.map((b) => (
          <div key={b.id} className="w-36 shrink-0">
            <BookCard book={b} sizes="144px" />
          </div>
        ))}
      </div>
    </section>
  );
}
