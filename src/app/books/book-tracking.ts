// Books-only analytics helpers. Kept here (not in src/lib/fbpixel.ts) so the
// shared furniture tracking module is untouched. Both calls are no-ops when
// the pixel / gtag hasn't loaded.

import type { PublicBook } from '@/lib/books';

export function trackAddToCartBook(book: PublicBook): void {
  if (typeof window === 'undefined') return;
  const value = book.published_price_aed ?? 0;
  window.fbq?.('track', 'AddToCart', {
    content_ids: [book.id],
    content_name: book.published_title ?? 'Book',
    content_category: `Books / ${book.published_category ?? ''}`,
    content_type: 'product',
    value,
    currency: 'AED',
  });
  window.gtag?.('event', 'add_to_cart', {
    currency: 'AED',
    value,
    items: [{ item_id: book.id, item_name: book.published_title ?? 'Book', item_category: 'Books', price: value }],
  });
}

export function trackBookOrderSent(itemCount: number, value: number): void {
  if (typeof window === 'undefined') return;
  window.fbq?.('track', 'InitiateCheckout', { num_items: itemCount, value, currency: 'AED', content_category: 'Books' });
  window.gtag?.('event', 'begin_checkout', { currency: 'AED', value, item_category: 'Books' });
}
