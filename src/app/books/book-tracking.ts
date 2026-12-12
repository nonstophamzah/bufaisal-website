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

/**
 * Fired once, when the order is reserved and has its FB- number (2026-12-13).
 * GA4 `generate_lead`, NOT `purchase`: the sale isn't final until staff
 * confirm on WhatsApp and orders can be cancelled or expire, so `purchase`
 * would report revenue that never arrives. transaction_id = the FB- order
 * number, so GA4 can be joined to the admin order export. Switch the event
 * name here if Hamzah decides to count reservations as purchases.
 */
export function trackBookOrderSent(order: {
  orderNo: string;
  total: number;
  items: Array<{ id: string; title: string; isbn?: string | null; price: number }>;
}): void {
  if (typeof window === 'undefined') return;
  window.fbq?.('track', 'InitiateCheckout', {
    num_items: order.items.length,
    value: order.total,
    currency: 'AED',
    content_category: 'Books',
    content_ids: order.items.map((i) => i.id),
  });
  window.gtag?.('event', 'generate_lead', {
    currency: 'AED',
    value: order.total,
    transaction_id: order.orderNo,
    lead_source: 'books_whatsapp_order',
    items: order.items.map((i) => ({
      item_id: i.isbn || i.id,
      item_name: i.title,
      item_category: 'Books',
      price: i.price,
      quantity: 1,
    })),
  });
}
