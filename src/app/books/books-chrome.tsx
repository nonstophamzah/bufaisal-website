'use client';

// Books-only header strip (sits under the shared Navbar) + cart drawer.
// The shared Navbar is furniture chrome and is not modified.

/* eslint-disable @next/next/no-img-element */

import Link from 'next/link';
import { BookOpen, ShoppingBag, Trash2, X } from 'lucide-react';
import { useLang } from '@/lib/lang';
import { useBookCart } from '@/lib/book-cart';
import { bookPhotoUrl } from '@/lib/books';

export function BooksHeader() {
  const { t } = useLang();
  const { count, setDrawerOpen } = useBookCart();
  return (
    <div className="fixed top-16 inset-x-0 z-40 bg-yellow border-b border-black/10">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-11 flex items-center justify-between">
        <Link href="/books" className="font-heading text-sm inline-flex items-center gap-1.5">
          <BookOpen size={16} /> {t('BUFAISAL BOOKS', 'كتب بوفيصل')}
        </Link>
        <button
          onClick={() => setDrawerOpen(true)}
          className="relative inline-flex items-center gap-1.5 text-sm font-bold"
          aria-label={t(`Cart, ${count} books`, `السلة، ${count} كتب`)}
        >
          <ShoppingBag size={20} />
          <span className="hidden sm:inline">{t('Cart', 'السلة')}</span>
          {count > 0 && (
            <span className="absolute -top-2 -right-2.5 sm:static min-w-[20px] h-5 px-1 rounded-full bg-black text-yellow text-[11px] leading-5 text-center">
              {count}
            </span>
          )}
        </button>
      </div>
    </div>
  );
}

export function CartDrawer() {
  const { t } = useLang();
  const { items, unavailable, subtotal, drawerOpen, setDrawerOpen, remove } = useBookCart();
  if (!drawerOpen) return null;
  const availableCount = items.filter((b) => !unavailable.has(b.id)).length;

  return (
    <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-label={t('Cart', 'السلة')}>
      <button className="absolute inset-0 bg-black/40" onClick={() => setDrawerOpen(false)} aria-label={t('Close', 'إغلاق')} />
      <div className="absolute top-0 bottom-0 end-0 w-full max-w-sm bg-white flex flex-col shadow-xl">
        <div className="flex items-center justify-between px-4 py-3 border-b">
          <p className="font-heading text-lg">{t('YOUR BOOKS', 'كتبك')} ({items.length})</p>
          <button onClick={() => setDrawerOpen(false)} aria-label={t('Close', 'إغلاق')}>
            <X />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {items.length === 0 && (
            <p className="text-gray-500 text-center py-10">{t('Your cart is empty.', 'السلة فارغة.')}</p>
          )}
          {items.map((b) => {
            const gone = unavailable.has(b.id);
            return (
              <div key={b.id} className={`flex gap-3 items-center ${gone ? 'opacity-50' : ''}`}>
                <img src={bookPhotoUrl(b.photo, 256) ?? ''} alt="" className="w-12 h-[72px] object-cover rounded bg-gray-100" />
                <div className="flex-1 min-w-0 text-sm">
                  <Link href={`/books/${b.slug}`} onClick={() => setDrawerOpen(false)} className="font-bold line-clamp-2">
                    {b.title}
                  </Link>
                  <p className="text-gray-500 text-xs">{b.condition}</p>
                  {gone ? (
                    <p className="text-red-600 text-xs font-bold">{t('No longer available', 'لم يعد متوفراً')}</p>
                  ) : (
                    <p className="font-bold">AED {b.price}</p>
                  )}
                </div>
                <button onClick={() => remove(b.id)} aria-label={t('Remove', 'إزالة')} className="p-2 text-gray-400">
                  <Trash2 size={16} />
                </button>
              </div>
            );
          })}
        </div>
        {items.length > 0 && (
          <div className="border-t p-4 space-y-3">
            <div className="flex justify-between font-bold">
              <span>{t('Books subtotal', 'مجموع الكتب')}</span>
              <span>AED {subtotal}</span>
            </div>
            <Link
              href="/books/cart"
              onClick={() => setDrawerOpen(false)}
              className={`block text-center py-3 rounded-lg font-bold ${availableCount ? 'bg-black text-yellow' : 'bg-gray-200 text-gray-500 pointer-events-none'}`}
            >
              {t('Continue to order details', 'متابعة لتفاصيل الطلب')}
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
