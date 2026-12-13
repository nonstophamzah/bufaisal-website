import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PRICING_SETTINGS,
  deliveryFee,
  detectKind,
  priceNeedsApproval,
  suggestBookPrice,
  type BookFacts,
} from '@/lib/book-pricing';
import { buildCartWhatsAppUrl } from '@/lib/books';

const NOW = new Date('2026-12-12T12:00:00Z');
const base = (over: Partial<BookFacts> = {}): BookFacts => ({
  condition: 'Good',
  format: 'Paperback',
  categories: [],
  lookupCategories: [],
  title: 'Some Novel',
  publishedDate: '2015',
  pageCount: 320,
  language: 'en',
  listPriceAed: null,
  googleRatings: null,
  wantToRead: null,
  now: NOW,
  ...over,
});
const ON = { ...DEFAULT_PRICING_SETTINGS, popular: { ...DEFAULT_PRICING_SETTINGS.popular, enabled: true } };

describe('suggestBookPrice — spec "done when"', () => {
  it('sealed book with AED 70 list price → AED 35', () => {
    const s = suggestBookPrice(base({ condition: 'New', listPriceAed: 70 }));
    expect(s.price).toBe(35);
    expect(s.reason).toContain('50% of AED 70');
  });
  it('sealed: min 30, max 40', () => {
    expect(suggestBookPrice(base({ condition: 'New', listPriceAed: 30 })).price).toBe(30);
    expect(suggestBookPrice(base({ condition: 'New', listPriceAed: 200 })).price).toBe(40);
  });
  it('old textbook → keep in store', () => {
    const s = suggestBookPrice(base({ categories: ['Textbooks & Education'], publishedDate: '2010' }));
    expect(s.keepInStore).toBe(true);
    expect(s.price).toBeNull();
  });
  it('recent textbook → 30% of new price', () => {
    expect(suggestBookPrice(base({ categories: ['Textbooks & Education'], publishedDate: '2023', listPriceAed: 200 })).price).toBe(40); // 30% = 60, capped at 40
    expect(suggestBookPrice(base({ categories: ['Textbooks & Education'], publishedDate: '2023', listPriceAed: 100 })).price).toBe(30);
  });
  it('academic publisher + big book → textbook (Campbell Biology, 2011 → keep in store)', () => {
    const s = suggestBookPrice(base({ title: 'Campbell Biology', publisher: 'Benjamin Cummings', pageCount: 1464, publishedDate: '2011', lookupCategories: ['Science'] }));
    expect(s.kind).toBe('textbook');
    expect(s.keepInStore).toBe(true);
  });
  it('a normal novel from Oxford UP stays general', () => {
    expect(suggestBookPrice(base({ publisher: 'Oxford University Press', pageCount: 240 })).kind).toBe('general');
  });
  it('unknown publication date never triggers keep-in-store', () => {
    expect(suggestBookPrice(base({ categories: ['Textbooks & Education'], publishedDate: null })).keepInStore).toBe(false);
  });
  it('encyclopedias / Reader\'s Digest → keep in store', () => {
    expect(suggestBookPrice(base({ title: "Reader's Digest Condensed Books" })).keepInStore).toBe(true);
  });
  it('AED 50 needs approval (excluded from Approve all)', () => {
    const f = base();
    expect(priceNeedsApproval(50, { ...f, kind: detectKind(f) })).toContain('Price over AED 40');
    expect(priceNeedsApproval(40, { ...f, kind: detectKind(f) })).toEqual([]);
  });
});

describe('tiers + popularity', () => {
  it('Fair → 10, Good → 15, Excellent → 20, Excellent hardcover → 25', () => {
    expect(suggestBookPrice(base({ condition: 'Fair' })).price).toBe(10);
    expect(suggestBookPrice(base({ condition: 'Good' })).price).toBe(15);
    expect(suggestBookPrice(base({ condition: 'Excellent' })).price).toBe(20);
    expect(suggestBookPrice(base({ condition: 'Excellent', format: 'Hardcover' })).price).toBe(25);
  });
  it('published in the last 3 years → 25 (30 for Excellent hardcover)', () => {
    expect(suggestBookPrice(base({ publishedDate: '2024' })).price).toBe(25);
    expect(suggestBookPrice(base({ publishedDate: '2025', condition: 'Excellent', format: 'Hardcover' })).price).toBe(30);
  });
  it("children's picture 10, chapter 15, capped at 15 even when popular", () => {
    expect(suggestBookPrice(base({ lookupCategories: ['Juvenile Fiction'], pageCount: 32 })).price).toBe(10);
    expect(suggestBookPrice(base({ lookupCategories: ['Juvenile Fiction'], pageCount: 250 })).price).toBe(15);
    const pop = suggestBookPrice(base({ lookupCategories: ['Juvenile Fiction'], pageCount: 250, wantToRead: 9000 }), ON);
    expect(pop.price).toBe(15);
  });
  it('popular bumps one tier only when switched on', () => {
    const f = base({ condition: 'Good', wantToRead: 3000 });
    expect(suggestBookPrice(f).price).toBe(15);
    expect(suggestBookPrice(f).wouldBePopular).toBe(true);
    const on = suggestBookPrice(f, ON);
    expect(on.price).toBe(20);
    expect(on.reason).toContain('Popular (+1 tier)');
    expect(on.popularReason).toBe('Open Library: 3,000 want-to-reads');
  });
  it('Arabic books: catalogue numbers ignored, only the AI can flag them', () => {
    expect(suggestBookPrice(base({ language: 'ar', wantToRead: 9000 }), ON).popular).toBe(false);
    expect(suggestBookPrice(base({ language: 'ar', aiPopular: true, aiPopularReason: 'Arabic classic' }), ON).popular).toBe(true);
  });
  it('AI verdict alone makes a book popular (Traction: 85 want-to-reads)', () => {
    const s = suggestBookPrice(base({ title: 'Traction', wantToRead: 85, aiPopular: true, aiPopularReason: 'Well-known business book' }), ON);
    expect(s.popular).toBe(true);
    expect(s.popularReason).toBe('AI: Well-known business book');
  });
  it('both signals are named when both trigger', () => {
    const s = suggestBookPrice(base({ wantToRead: 5000, aiPopular: true, aiPopularReason: 'Bestseller' }), ON);
    expect(s.popularReason).toBe('Open Library: 5,000 want-to-reads + AI: Bestseller');
  });
  it('never more than 50% of the new price', () => {
    expect(suggestBookPrice(base({ condition: 'Excellent', listPriceAed: 30 })).price).toBe(15);
  });
});

describe('delivery fees', () => {
  it('Ajman 20, Dubai 25, free from 200, pickup free', () => {
    expect(deliveryFee('delivery', 'Ajman', 50)).toBe(20);
    expect(deliveryFee('delivery', 'Dubai', 50)).toBe(25);
    expect(deliveryFee('delivery', 'Al Ain', 50)).toBe(25);
    expect(deliveryFee('delivery', 'Dubai', 200)).toBe(0);
    expect(deliveryFee('pickup', null, 10)).toBe(0);
    expect(deliveryFee('delivery', null, 10)).toBeNull();
  });
  it('WhatsApp message carries the fee and total', () => {
    const url = buildCartWhatsAppUrl(
      [{ id: '1', slug: 'x-abc123', title: 'X', author: null, price: 30, condition: 'Good', photo: null }],
      { name: 'Ali', method: 'delivery', emirate: 'Dubai', area: 'JLT', orderNo: 'FB-1001', deliveryFee: 25, total: 55 }
    );
    const text = decodeURIComponent(url.split('text=')[1]);
    expect(text).toContain('🚚 Delivery fee: 25 AED');
    expect(text).toContain('🧾 Total: 55 AED');
  });
});
