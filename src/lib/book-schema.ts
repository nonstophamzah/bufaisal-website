// Book + Product JSON-LD for /books/[slug] (resolver-per-concern: its own
// file so it can be unit-tested). Pure — settings are passed in.

import type { DeliverySettings } from '@/lib/book-pricing';
import { bookPhotoUrl, type PublicBook } from '@/lib/books';

const BASE_URL = 'https://bufaisal.ae';

/**
 * Offer-level shipping for Merchant Center (books only — furniture keeps its
 * own rates in augment-product-schema.ts). Built from admin delivery settings.
 * Google supports DefinedRegion.addressRegion only for US/AU/JP, so a
 * per-emirate rate can't be expressed: we publish ONE UAE rate = the highest
 * emirate fee (never under-quotes; Ajman customers pay less). Per-emirate
 * fees and free delivery from the threshold go in Merchant Center shipping
 * settings — Google's offer markup has no free-shipping-threshold property.
 */
export function buildBookShipping(delivery: DeliverySettings): Record<string, unknown> {
  const fees = Object.values(delivery.fees).filter((n) => typeof n === 'number' && n >= 0);
  const rate = fees.length ? Math.max(...fees) : 25;
  return {
    '@type': 'OfferShippingDetails',
    shippingRate: { '@type': 'MonetaryAmount', value: rate, currency: 'AED' },
    shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'AE' },
    deliveryTime: {
      '@type': 'ShippingDeliveryTime',
      handlingTime: { '@type': 'QuantitativeValue', minValue: 0, maxValue: 1, unitCode: 'DAY' },
      transitTime: { '@type': 'QuantitativeValue', minValue: 1, maxValue: 2, unitCode: 'DAY' },
    },
  };
}

/**
 * Book + Product JSON-LD (Merchant Center pulls books from this). Book for
 * the bibliographic facts, Product/Offer for price + availability. GTIN-13
 * of a book is its ISBN-13. Brand = publisher, else author (Google wants a
 * brand or GTIN; we send both when we have them).
 */
export function buildBookSchema(book: PublicBook, inStock: boolean, delivery: DeliverySettings): Record<string, unknown> {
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
      shippingDetails: buildBookShipping(delivery),
    },
  };
}
