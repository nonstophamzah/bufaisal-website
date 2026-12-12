'use client';

import Image from 'next/image';
import Link from 'next/link';
import { Check, Plus } from 'lucide-react';
import { useLang } from '@/lib/lang';
import { useBookCart } from '@/lib/book-cart';
import { trackAddToCartBook } from './book-tracking';
import { bookGradeLabel, type PublicBook } from '@/lib/books';

/** Grid card: 2:3 book-shaped photo, title, author, condition, price, Add to cart. */
const GRID_SIZES =
  '(max-width: 639px) calc(50vw - 24px), (max-width: 1023px) calc(33.4vw - 27px), (max-width: 1279px) calc(25vw - 28px), 230px';

export default function BookCard({
  book,
  priority = false,
  sizes = GRID_SIZES,
}: {
  book: PublicBook;
  priority?: boolean;
  /** Rendered image width — see the Cloudinary sizing rules in CLAUDE.md. */
  sizes?: string;
}) {
  const { t } = useLang();
  const cart = useBookCart();
  const inCart = cart.has(book.id);

  return (
    <div className="flex flex-col">
      <Link href={`/books/${book.published_slug}`} className="group block">
        <div className="relative aspect-[2/3] rounded-lg overflow-hidden bg-gray-100">
          {book.worker_photo_front_url && (
            <Image
              src={book.worker_photo_front_url}
              alt={`${book.published_title ?? 'Book'}${book.published_author ? ` by ${book.published_author}` : ''}`}
              fill
              className="object-cover group-hover:scale-[1.02] transition-transform"
              sizes={sizes}
              priority={priority}
            />
          )}
          {book.published_condition_grade && (
            <span className="absolute top-2 start-2 bg-white/90 text-[11px] font-bold px-2 py-0.5 rounded">
              {bookGradeLabel(book.published_condition_grade)}
            </span>
          )}
          {book.published_popular && (
            <span className="absolute bottom-2 start-2 bg-yellow text-black text-[11px] font-bold px-2 py-0.5 rounded">
              ⭐ {t('Popular pick', 'الأكثر طلباً')}
            </span>
          )}
        </div>
        <p className="mt-2 font-bold text-sm leading-snug line-clamp-2">{book.published_title}</p>
        {book.published_author && <p className="text-xs text-gray-500 line-clamp-1">{book.published_author}</p>}
      </Link>
      <div className="mt-1 flex items-center justify-between gap-2">
        <p className="font-heading text-base whitespace-nowrap">AED {book.published_price_aed}</p>
        <button
          onClick={() => {
            if (inCart) return cart.setDrawerOpen(true);
            cart.add(book);
            trackAddToCartBook(book);
          }}
          className={`text-xs font-bold px-2.5 py-1.5 rounded-md inline-flex items-center gap-1 ${
            inCart ? 'bg-green-50 text-green-700 border border-green-200' : 'bg-black text-yellow'
          }`}
          aria-label={inCart ? t('In cart', 'في السلة') : t('Add to cart', 'أضف للسلة')}
        >
          {inCart ? <Check size={14} /> : <Plus size={14} />}
          {inCart ? t('In cart', 'في السلة') : t('Add', 'أضف')}
        </button>
      </div>
    </div>
  );
}
