import { describe, expect, it } from 'vitest';
import {
  BOOK_ORDER_MARKER,
  buildBookSlug,
  buildBookWhatsAppUrl,
  isValidIsbn,
  normalizeIsbn,
  sanitizeBookSearch,
  slugify,
  type PublicBook,
} from '@/lib/books';

describe('ISBN helpers', () => {
  it('normalizes hyphens and spaces', () => {
    expect(normalizeIsbn('978-0-7352-1129-2')).toBe('9780735211292');
    expect(normalizeIsbn(' 0-306-40615-2 ')).toBe('0306406152');
  });

  it('accepts valid ISBN-13 and ISBN-10 (Atomic Habits, classic test ISBN)', () => {
    expect(isValidIsbn('9780735211292')).toBe(true);
    expect(isValidIsbn('0306406152')).toBe(true);
    expect(isValidIsbn('080442957X')).toBe(true);
  });

  it('rejects bad check digits and non-book EANs', () => {
    expect(isValidIsbn('9780735211293')).toBe(false);
    expect(isValidIsbn('6291041500213')).toBe(false); // grocery EAN, not 978/979
    expect(isValidIsbn('')).toBe(false);
  });
});

describe('slugs', () => {
  it('builds a readable, unique slug', () => {
    expect(buildBookSlug('Atomic Habits', 'James Clear', 'a1b2c3d4-0000-0000-0000-000000000000')).toBe(
      'atomic-habits-james-clear-a1b2c3'
    );
  });

  it('falls back for Arabic-only titles', () => {
    expect(slugify('الخيميائي')).toBe('');
    expect(buildBookSlug('الخيميائي', null, 'ffeedd00-0000-0000-0000-000000000000')).toBe('book-ffeedd');
  });
});

describe('WhatsApp message', () => {
  const book: PublicBook = {
    id: 'x',
    published_title: 'Atomic Habits',
    published_author: 'James Clear',
    published_category: 'Self-Help',
    published_slug: 'atomic-habits-james-clear-a1b2c3',
    published_price_aed: 25,
    published_condition_grade: 'Good',
    published_at: null,
    worker_photo_front_url: null,
    published_isbn_13: '9780735211292',
  };

  it('starts with the routing marker so respond.io can route it', () => {
    const url = buildBookWhatsAppUrl(book, 'FB-AD');
    const text = decodeURIComponent(new URL(url).searchParams.get('text') ?? '');
    expect(text.split('\n')[0]).toBe(BOOK_ORDER_MARKER);
    expect(text).toContain('25 AED');
    expect(text).toContain('https://bufaisal.ae/books/atomic-habits-james-clear-a1b2c3?s=fa');
    expect(url.startsWith('https://api.whatsapp.com/send?phone=971585932499')).toBe(true);
  });
});

describe('search sanitizing', () => {
  it('strips PostgREST filter syntax', () => {
    expect(sanitizeBookSearch('harry, potter) (x*')).toBe('harry potter x');
  });
});

import { buildCartWhatsAppUrl, booksHref, parseBookFilters } from '@/lib/books';

describe('cart WhatsApp message', () => {
  const items = [
    { id: 'a', slug: 'atomic-habits-james-clear-a1b2c3', title: 'Atomic Habits', author: 'James Clear', price: 25, condition: 'Good', photo: null },
    { id: 'b', slug: 'the-alchemist-paulo-coelho-ffee00', title: 'The Alchemist', author: null, price: 10, condition: 'Fair', photo: null },
  ];

  it('lists every book, subtotal, delivery area — no fee line unless the API supplied one', () => {
    const url = buildCartWhatsAppUrl(items, { name: 'Sara', method: 'delivery', emirate: 'Dubai', area: 'Al Nahda' }, 'IG-AD');
    const text = new URL(url).searchParams.get('text') ?? '';
    expect(text.split('\n')[0]).toBe('📚 BOOK ORDER');
    expect(text).toContain('1. Atomic Habits — James Clear (Good) — 25 AED #a1b2c3');
    expect(text).toContain('2. The Alchemist (Fair) — 10 AED #ffee00');
    expect(text).toContain('Books subtotal: 35 AED');
    expect(text).toContain('Delivery: Al Nahda, Dubai');
    expect(text).not.toMatch(/delivery fee|\bfee\b/i);
    expect(text).not.toContain('Ref:');
  });

  it('pickup orders say pickup', () => {
    const text = new URL(buildCartWhatsAppUrl(items, { name: 'Ali', method: 'pickup' })).searchParams.get('text') ?? '';
    expect(text).toContain('Pickup at the Ajman shop');
  });
});

describe('filters in the URL', () => {
  it('round-trips and drops junk values', () => {
    const f = parseBookFilters({ category: 'fiction', price: '25', cond: 'Good', lang: 'Arabic', sort: 'price_asc', q: 'harry' });
    expect(booksHref(f)).toBe('/books?category=fiction&q=harry&price=25&cond=Good&lang=Arabic&sort=price_asc');
    const junk = parseBookFilters({ category: 'nope', price: '99', cond: 'Mint', sort: 'random' });
    expect(booksHref(junk)).toBe('/books');
  });
});

import { cleanBookCategories, normalizeUaeMobile, MAX_BOOK_CATEGORIES } from '@/lib/books';

describe('multi-category', () => {
  it('keeps known categories, order, no duplicates, max 4', () => {
    expect(cleanBookCategories(['Young Adult', 'Romance', 'Romance', 'Nonsense', 'Fiction'])).toEqual([
      'Young Adult',
      'Romance',
      'Fiction',
    ]);
    expect(cleanBookCategories(['Fiction', 'Romance', 'Horror', 'Humor', 'Classics']).length).toBe(MAX_BOOK_CATEGORIES);
    expect(cleanBookCategories('Fiction')).toEqual([]);
  });
});

describe('UAE mobile', () => {
  it('accepts common formats and normalizes to +971', () => {
    expect(normalizeUaeMobile('050 123 4567')).toBe('+971501234567');
    expect(normalizeUaeMobile('+971 50 123 4567')).toBe('+971501234567');
    expect(normalizeUaeMobile('00971501234567')).toBe('+971501234567');
    expect(normalizeUaeMobile('501234567')).toBe('+971501234567');
  });
  it('rejects non-mobiles', () => {
    expect(normalizeUaeMobile('06 123 4567')).toBeNull();
    expect(normalizeUaeMobile('12345')).toBeNull();
  });
});

describe('order number in the WhatsApp message', () => {
  it('rides on the first line next to the routing marker', () => {
    const url = buildCartWhatsAppUrl(
      [{ id: 'a', slug: 'x-abc123', title: 'T', author: null, price: 10, condition: 'Good', photo: null }],
      { name: 'Sara', phone: '+971501234567', method: 'pickup', orderNo: 'FB-1042' }
    );
    const text = new URL(url).searchParams.get('text') ?? '';
    expect(text.split('\n')[0]).toBe('📚 BOOK ORDER FB-1042');
    expect(text).toContain('📞 +971501234567');
  });
});

describe('shelf location + ISBN editions (2026-12-12)', () => {
  it('cleans shelf codes', async () => {
    const { cleanShelfLocation } = await import('@/lib/books');
    expect(cleanShelfLocation('  b3 ')).toBe('B3');
    expect(cleanShelfLocation('box   12')).toBe('BOX 12');
    expect(cleanShelfLocation('   ')).toBeNull();
    expect(cleanShelfLocation(5)).toBeNull();
    expect(cleanShelfLocation('x'.repeat(50))!.length).toBe(30);
  });

  it('puts the shelf in the WhatsApp order message', async () => {
    const { buildCartWhatsAppUrl } = await import('@/lib/books');
    const url = buildCartWhatsAppUrl(
      [{ id: '1', slug: 'traction-gino-wickman-abc123', title: 'Traction', author: 'Gino Wickman', price: 15, condition: 'Good', photo: null, location: 'B3' }],
      { name: 'Ali', method: 'pickup', orderNo: 'FB-1001' }
    );
    const text = decodeURIComponent(url.split('text=')[1]);
    expect(text).toContain('#abc123 📍B3');
  });

  it('converts ISBN-10 to ISBN-13', async () => {
    const { isbn10to13 } = await import('@/lib/book-lookup');
    expect(isbn10to13('0306406152')).toBe('9780306406157');
    expect(isbn10to13('123')).toBeNull();
  });
});
