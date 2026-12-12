/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from 'vitest';
import { buildBookSchema } from '@/lib/book-schema';
import { DEFAULT_DELIVERY_SETTINGS } from '@/lib/book-pricing';
import type { PublicBook } from '@/lib/books';

export const SAMPLE_BOOK = {
  id: '6f1c2d3e-0000-4000-8000-000000000001',
  published_slug: 'the-alchemist-paulo-coelho-000001',
  published_title: 'The Alchemist',
  published_author: 'Paulo Coelho',
  published_publisher: 'HarperOne',
  published_isbn_13: '9780062315007',
  published_price_aed: 20,
  published_condition_grade: 'Excellent',
  published_summary: 'A shepherd boy travels from Spain to Egypt in search of treasure.',
  published_format: 'Paperback',
  published_language: 'en',
  published_page_count: 208,
  published_category: 'Fiction',
  published_categories: ['Fiction', 'Classics'],
  worker_photo_front_url: 'https://res.cloudinary.com/df8y0k626/image/upload/v1/books/front.jpg',
  worker_photo_back_url: 'https://res.cloudinary.com/df8y0k626/image/upload/v1/books/back.jpg',
  worker_photo_3_url: null,
} as unknown as PublicBook;

describe('buildBookSchema', () => {
  it('has the Merchant Center fields + one AE shipping rate from settings', () => {
    const s = buildBookSchema(SAMPLE_BOOK, true, DEFAULT_DELIVERY_SETTINGS) as any;
    expect(s.gtin13).toBe('9780062315007');
    expect(s.brand).toEqual({ '@type': 'Brand', name: 'HarperOne' });
    expect(s.offers.availability).toBe('https://schema.org/InStock');
    expect(s.offers.itemCondition).toBe('https://schema.org/UsedCondition');
    expect(s.offers.shippingDetails.shippingRate).toEqual({ '@type': 'MonetaryAmount', value: 25, currency: 'AED' });
    expect(s.offers.shippingDetails.shippingDestination.addressCountry).toBe('AE');
    expect(s.offers.shippingDetails.deliveryTime.transitTime.maxValue).toBe(2);
    expect(s.image[0]).toContain('/image/upload/f_auto,q_75,w_1200');
  });
  it('held/sold → OutOfStock; fee follows settings', () => {
    const s = buildBookSchema(SAMPLE_BOOK, false, { fees: { Ajman: 15, Dubai: 30 }, freeThreshold: 200 }) as any;
    expect(s.offers.availability).toBe('https://schema.org/OutOfStock');
    expect(s.offers.shippingDetails.shippingRate.value).toBe(30);
  });
});
