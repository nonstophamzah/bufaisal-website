// Books — shared constants, types and pure helpers for bufaisal.ae/books.
//
// Books live in their OWN table (book_items, migration 026), never in
// shop_items. See supabase/migrations/026_books.sql for why. Nothing in
// this file is imported by the furniture code paths.
//
// Safe to import from client AND server components (no secrets, no DB).

import { REF_SHORT, type RefCode } from '@/lib/attribution';

export type BookStatus = 'processing' | 'pending' | 'published' | 'held' | 'sold' | 'archived';
export type BookGrade = 'New' | 'Excellent' | 'Good' | 'Fair';

export const BOOK_GRADES: BookGrade[] = ['New', 'Excellent', 'Good', 'Fair'];

/** Display label — 'New' is stored as 'New' but shown as "New / sealed". */
export function bookGradeLabel(g: string | null | undefined): string {
  return g === 'New' ? 'New / sealed' : g ?? 'Used';
}

/** Quick-tap price tiers on the upload screen. Any other price can be typed. */
export const BOOK_PRICE_TIERS = [10, 15, 20, 25, 30, 35, 40] as const;

/**
 * Instagram link for the books empty state. Points at the main Bufaisal
 * account until the separate books account exists — swap the URL here.
 */
export const BOOKS_INSTAGRAM_URL = 'https://www.instagram.com/bufaisal.books';
export const BOOKS_INSTAGRAM_HANDLE = '@bufaisal.books';

/** Same WhatsApp number as furniture (decided 2026-12-10). */
export const BOOKS_WHATSAPP_NUMBER = '971585932499';

/**
 * First line of every book WhatsApp message. respond.io routes chats whose
 * first message contains this marker to the books staff member, so book
 * orders don't get buried in the furniture queue. Changing this string
 * requires changing the matching respond.io workflow.
 */
export const BOOK_ORDER_MARKER = '📚 BOOK ORDER';

export interface BookCategory {
  slug: string;
  name: string;
  nameAr: string;
}

/**
 * Category list. `name` is the value stored in *_category / *_categories.
 * A book can sit in several (published_categories, first = primary) —
 * e.g. ["Fiction", "Young Adult", "Romance"]. Order here = chip order.
 */
export const BOOK_CATEGORIES: BookCategory[] = [
  { slug: 'fiction', name: 'Fiction', nameAr: 'روايات وأدب' },
  { slug: 'non-fiction', name: 'Non-Fiction', nameAr: 'كتب غير روائية' },
  { slug: 'romance', name: 'Romance', nameAr: 'روايات رومانسية' },
  { slug: 'mystery-thriller', name: 'Mystery & Thriller', nameAr: 'غموض وإثارة' },
  { slug: 'fantasy-sci-fi', name: 'Fantasy & Sci-Fi', nameAr: 'خيال وخيال علمي' },
  { slug: 'horror', name: 'Horror', nameAr: 'رعب' },
  { slug: 'humor', name: 'Humor', nameAr: 'كوميديا' },
  { slug: 'classics', name: 'Classics', nameAr: 'كلاسيكيات' },
  { slug: 'young-adult', name: 'Young Adult', nameAr: 'كتب اليافعين' },
  { slug: 'children', name: "Children's Books", nameAr: 'كتب أطفال' },
  { slug: 'self-help', name: 'Self-Help', nameAr: 'تطوير الذات' },
  { slug: 'business', name: 'Business & Money', nameAr: 'أعمال ومال' },
  { slug: 'history-biography', name: 'History & Biography', nameAr: 'تاريخ وسير' },
  { slug: 'religion', name: 'Religion & Spirituality', nameAr: 'دين وروحانيات' },
  { slug: 'cooking', name: 'Cooking & Food', nameAr: 'طبخ' },
  { slug: 'textbooks', name: 'Textbooks & Education', nameAr: 'كتب دراسية' },
  { slug: 'arabic', name: 'Arabic Books', nameAr: 'كتب عربية' },
  { slug: 'other', name: 'Other', nameAr: 'أخرى' },
];

/** Max categories one book can carry. */
export const MAX_BOOK_CATEGORIES = 4;

/** Keep only known category names, de-duplicated, in the given order. */
export function cleanBookCategories(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const out: string[] = [];
  for (const c of input) {
    if (typeof c === 'string' && BOOK_CATEGORY_NAMES_SET.has(c) && !out.includes(c)) out.push(c);
  }
  return out.slice(0, MAX_BOOK_CATEGORIES);
}

export const BOOK_CATEGORY_NAMES = BOOK_CATEGORIES.map((c) => c.name);
const BOOK_CATEGORY_NAMES_SET = new Set(BOOK_CATEGORY_NAMES);

export function getBookCategoryBySlug(slug: string | null | undefined): BookCategory | undefined {
  if (!slug) return undefined;
  return BOOK_CATEGORIES.find((c) => c.slug === slug);
}

export function getBookCategoryByName(name: string | null | undefined): BookCategory | undefined {
  if (!name) return undefined;
  return BOOK_CATEGORIES.find((c) => c.name === name);
}

/** Columns the public pages read. Keep feeds lean — never select('*'). */
export const BOOK_PUBLIC_COLUMNS = [
  'id',
  'published_title',
  'published_subtitle',
  'published_author',
  'published_category',
  'published_categories',
  'published_popular',
  'published_format',
  'published_language',
  'published_publisher',
  'published_published_date',
  'published_page_count',
  'published_isbn_13',
  'published_isbn_10',
  'published_series_name',
  'published_series_number',
  'published_reading_age',
  'published_summary',
  'published_seo_title',
  'published_meta_description',
  'published_slug',
  'published_price_aed',
  'published_condition_grade',
  'published_at',
  'worker_photo_front_url',
  'worker_photo_back_url',
  'worker_photo_3_url',
  'worker_shop_id',
  'worker_note',
  'updated_at',
].join(', ');

/** Columns the feed / grid needs (subset of BOOK_PUBLIC_COLUMNS). */
export const BOOK_CARD_COLUMNS = [
  'id',
  'published_title',
  'published_author',
  'published_category',
  'published_categories',
  'published_popular',
  'published_slug',
  'published_price_aed',
  'published_condition_grade',
  'published_at',
  'worker_photo_front_url',
].join(', ');

export interface PublicBook {
  id: string;
  published_title: string | null;
  published_subtitle?: string | null;
  published_author: string | null;
  published_category: string | null;
  published_categories?: string[] | null;
  published_format?: string | null;
  published_language?: string | null;
  published_publisher?: string | null;
  published_published_date?: string | null;
  published_page_count?: number | null;
  published_isbn_13?: string | null;
  published_isbn_10?: string | null;
  published_series_name?: string | null;
  published_series_number?: number | null;
  published_reading_age?: string | null;
  published_summary?: string | null;
  published_seo_title?: string | null;
  published_meta_description?: string | null;
  published_slug: string | null;
  published_price_aed: number | null;
  published_condition_grade: string | null;
  published_popular?: boolean | null;
  published_at: string | null;
  worker_photo_front_url: string | null;
  worker_photo_back_url?: string | null;
  worker_photo_3_url?: string | null;
  worker_shop_id?: string | null;
  worker_note?: string | null;
  updated_at?: string | null;
}

/** Full admin row (all prefixes). */
export interface BookItem extends Record<string, unknown> {
  id: string;
  created_at: string;
  status: BookStatus;
  worker_id: string;
  worker_shop_id: string;
  worker_isbn: string | null;
  worker_condition_grade: BookGrade;
  worker_price_aed: number;
  worker_note: string | null;
  shelf_location?: string | null;
  worker_list_price_aed?: number | null;
  worker_format?: string | null;
  keep_in_store_override?: boolean | null;
  lookup_format?: string | null;
  lookup_list_price_aed?: number | null;
  lookup_ratings_count?: number | null;
  lookup_want_to_read?: number | null;
  suggested_price_aed?: number | null;
  suggested_reason?: string | null;
  keep_in_store?: boolean | null;
  popular?: boolean | null;
  popular_reason?: string | null;
  admin_popular?: boolean | null;
  ai_popular?: boolean | null;
  ai_popular_reason?: string | null;
  published_popular?: boolean | null;
  admin_removed_reason?: string | null;
  worker_photo_front_url: string;
  worker_photo_back_url: string;
  worker_photo_3_url: string | null;
  lookup_source: string | null;
  lookup_title: string | null;
  lookup_authors: string[] | null;
  lookup_publisher: string | null;
  lookup_published_date: string | null;
  lookup_page_count: number | null;
  lookup_language?: string | null;
  lookup_categories?: string[] | null;
  lookup_isbn_13: string | null;
  lookup_isbn_10: string | null;
  ai_title: string | null;
  ai_subtitle: string | null;
  ai_author: string | null;
  ai_category: string | null;
  ai_categories: string[] | null;
  admin_isbn: string | null;
  admin_categories: string[] | null;
  ai_format: string | null;
  ai_language: string | null;
  ai_summary: string | null;
  ai_confidence: number | null;
  ai_flags: string[] | null;
  admin_title: string | null;
  admin_author: string | null;
  admin_category: string | null;
  admin_summary: string | null;
  admin_price_aed: number | null;
  admin_condition_grade: BookGrade | null;
  published_title: string | null;
  published_author: string | null;
  published_slug: string | null;
  published_price_aed: number | null;
  published_at: string | null;
  sold_at: string | null;
  sold_channel: string | null;
}

// ---------------------------------------------------------------------
// ISBN helpers
// ---------------------------------------------------------------------

/** Strip spaces/hyphens; uppercase the ISBN-10 'X' check digit. */
export function normalizeIsbn(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw.replace(/[^0-9Xx]/g, '').toUpperCase();
}

export function isValidIsbn13(isbn: string): boolean {
  if (!/^97[89]\d{10}$/.test(isbn)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(isbn[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (sum % 10)) % 10 === Number(isbn[12]);
}

export function isValidIsbn10(isbn: string): boolean {
  if (!/^\d{9}[\dX]$/.test(isbn)) return false;
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const v = isbn[i] === 'X' ? 10 : Number(isbn[i]);
    sum += v * (10 - i);
  }
  return sum % 11 === 0;
}

export function isValidIsbn(raw: string | null | undefined): boolean {
  const isbn = normalizeIsbn(raw);
  return isValidIsbn13(isbn) || isValidIsbn10(isbn);
}

// ---------------------------------------------------------------------
// Slugs + URLs
// ---------------------------------------------------------------------

/** URL-safe ASCII slug. Arabic-only titles fall back to 'book'. */
export function slugify(text: string, maxLen = 60): string {
  const s = text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return s.slice(0, maxLen).replace(/-+$/g, '');
}

/**
 * /books/<title>-<author>-<6-char id suffix>. The suffix keeps two copies of
 * the same title on distinct URLs without ugly numeric IDs.
 */
export function buildBookSlug(title: string | null, author: string | null, id: string): string {
  const base = slugify([title, author].filter(Boolean).join(' ')) || 'book';
  return `${base}-${id.replace(/-/g, '').slice(0, 6)}`;
}

/** Cloudinary transform for a book photo; non-Cloudinary URLs pass through. */
export function bookPhotoUrl(url: string | null | undefined, width = 1200): string | null {
  if (!url) return null;
  if (!url.includes('res.cloudinary.com') || !url.includes('/image/upload/')) return url;
  return url.replace('/image/upload/', `/image/upload/f_auto,q_75,w_${width},c_limit/`);
}

/** Pre-filled WhatsApp link for one book. Marker is always the first line. */
export function buildBookWhatsAppUrl(book: PublicBook, ref?: RefCode | string): string {
  const lines: string[] = [BOOK_ORDER_MARKER, 'Hi! Is this book still available?', ''];
  const title = book.published_title ?? 'Book';
  lines.push(`📖 ${title}${book.published_author ? ` — ${book.published_author}` : ''}`);
  if (book.published_condition_grade) lines.push(`✨ Condition: ${bookGradeLabel(book.published_condition_grade)}`);
  if (book.published_price_aed) lines.push(`💰 ${book.published_price_aed} AED`);
  if (book.published_isbn_13) lines.push(`🔖 ISBN ${book.published_isbn_13}`);
  const short = ref ? REF_SHORT[ref as RefCode] : undefined;
  lines.push('', `https://bufaisal.ae/books/${book.published_slug}${short ? `?s=${short}` : ''}`);
  return `https://api.whatsapp.com/send?phone=${BOOKS_WHATSAPP_NUMBER}&text=${encodeURIComponent(lines.join('\n'))}`;
}

/**
 * Strip characters that would break a PostgREST `.or(...)` filter string
 * (commas, parentheses) — see the "Unescaped user input in .or()" item in
 * CLAUDE.md. Books never repeat that bug.
 */
export function sanitizeBookSearch(q: string): string {
  return q.replace(/[,()*%\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
}

/** Safe JSON-LD payload (same rule as /item/[id]: no </script> breakout). */
export function escapeJsonLd(payload: unknown): string {
  return JSON.stringify(payload)
    .replace(/<\/(script)/gi, '<\\/$1')
    .replace(/</g, '\\u003c');
}

export const BOOKS_PAGE_SIZE = 48;

// ---------------------------------------------------------------------
// Listing filters + sort (URL params on /books — shareable links)
// ---------------------------------------------------------------------

export type BookSort = 'new' | 'price_asc' | 'price_desc' | 'title';
export const BOOK_SORTS: { id: BookSort; en: string; ar: string }[] = [
  { id: 'new', en: 'Newest', ar: 'الأحدث' },
  { id: 'price_asc', en: 'Price: low to high', ar: 'السعر: من الأقل' },
  { id: 'price_desc', en: 'Price: high to low', ar: 'السعر: من الأعلى' },
  { id: 'title', en: 'Title A–Z', ar: 'العنوان أ–ي' },
];

/** Price buckets. '25' means 25 and above. */
export const BOOK_PRICE_FILTERS = ['10', '15', '20', '25'] as const;
export const BOOK_LANGUAGE_FILTERS = [
  { id: 'English', en: 'English', ar: 'إنجليزي' },
  { id: 'Arabic', en: 'Arabic', ar: 'عربي' },
] as const;

export interface BookFilters {
  category: string | null;
  q: string;
  price: string | null;
  cond: string | null;
  lang: string | null;
  sort: BookSort;
}

export function parseBookFilters(sp: Record<string, string | undefined>): BookFilters {
  const price = BOOK_PRICE_FILTERS.includes(sp.price as (typeof BOOK_PRICE_FILTERS)[number]) ? sp.price! : null;
  const cond = BOOK_GRADES.includes(sp.cond as BookGrade) ? sp.cond! : null;
  const lang = BOOK_LANGUAGE_FILTERS.some((l) => l.id === sp.lang) ? sp.lang! : null;
  const sort = BOOK_SORTS.some((s) => s.id === sp.sort) ? (sp.sort as BookSort) : 'new';
  const category = getBookCategoryBySlug(sp.category)?.slug ?? null;
  return { category, q: (sp.q ?? '').slice(0, 80), price, cond, lang, sort };
}

export function booksHref(f: Partial<BookFilters> & { page?: number }): string {
  const sp = new URLSearchParams();
  if (f.category) sp.set('category', f.category);
  if (f.q) sp.set('q', f.q);
  if (f.price) sp.set('price', f.price);
  if (f.cond) sp.set('cond', f.cond);
  if (f.lang) sp.set('lang', f.lang);
  if (f.sort && f.sort !== 'new') sp.set('sort', f.sort);
  if (f.page && f.page > 1) sp.set('page', String(f.page));
  const s = sp.toString();
  return s ? `/books?${s}` : '/books';
}

// ---------------------------------------------------------------------
// Cart → one WhatsApp order message
// ---------------------------------------------------------------------

export interface CartBook {
  id: string;
  slug: string;
  title: string;
  author: string | null;
  price: number;
  condition: string | null;
  photo: string | null;
  /** ISBN-13 (for analytics items). Optional: older carts don't have it. */
  isbn?: string | null;
  /** Shelf/box code — filled in by the order API after reserving, never from public pages. */
  location?: string | null;
}

export interface CartOrderDetails {
  name: string;
  phone?: string;
  /** Set once the order is saved + books are held (FB-1042). */
  orderNo?: string;
  method: 'delivery' | 'pickup';
  emirate?: string;
  area?: string;
  note?: string;
  /** AED, from the order API (server-computed). 0 = free. Undefined = not shown. */
  deliveryFee?: number | null;
  /** Books subtotal + delivery fee, from the order API. */
  total?: number | null;
}

export const UAE_EMIRATES = [
  'Ajman', 'Sharjah', 'Dubai', 'Abu Dhabi', 'Al Ain', 'Umm Al Quwain', 'Ras Al Khaimah', 'Fujairah',
] as const;

/**
 * One WhatsApp message for the whole cart. First line is the routing
 * marker. No delivery fee is quoted (decided 2026-12-11) — staff confirm
 * it in the chat.
 */
export function buildCartWhatsAppUrl(items: CartBook[], d: CartOrderDetails, ref?: RefCode | string): string {
  const subtotal = items.reduce((s, b) => s + b.price, 0);
  const short = ref ? REF_SHORT[ref as RefCode] : undefined;
  const lines: string[] = [
    BOOK_ORDER_MARKER + (d.orderNo ? ` ${d.orderNo}` : ''),
    `Hi! I'd like to order ${items.length} book${items.length === 1 ? '' : 's'}:`,
    '',
  ];
  items.forEach((b, i) => {
    // #code = slug suffix, so staff can tell two copies of the same title
    // apart (searchable in /admin/books).
    // 📍 = shelf/box, so whoever answers can walk straight to the copy.
    lines.push(
      `${i + 1}. ${b.title}${b.author ? ` — ${b.author}` : ''} (${bookGradeLabel(b.condition)}) — ${b.price} AED #${b.slug.slice(-6)}` +
        (b.location ? ` 📍${b.location}` : '')
    );
  });
  lines.push('', `💰 Books subtotal: ${subtotal} AED`);
  if (typeof d.deliveryFee === 'number') {
    lines.push(d.method === 'pickup' ? '🚚 Delivery: none (pickup)' : `🚚 Delivery fee: ${d.deliveryFee === 0 ? 'FREE' : `${d.deliveryFee} AED`}`);
    lines.push(`🧾 Total: ${typeof d.total === 'number' ? d.total : subtotal + d.deliveryFee} AED`);
  }
  lines.push('');
  lines.push(`👤 Name: ${d.name}`);
  if (d.phone) lines.push(`📞 ${d.phone}`);
  if (d.method === 'pickup') {
    lines.push('🏪 Pickup at the Ajman shop');
  } else {
    lines.push(`🚚 Delivery: ${[d.area, d.emirate].filter(Boolean).join(', ')}`);
  }
  if (d.note) lines.push(`📝 ${d.note}`);
  // Source code rides on a link (never a visible "Ref:" line — CLAUDE.md
  // attribution convention), so respond.io's "?s=" matcher still works.
  lines.push('', `https://bufaisal.ae/books${short ? `?s=${short}` : ''}`);
  return `https://api.whatsapp.com/send?phone=${BOOKS_WHATSAPP_NUMBER}&text=${encodeURIComponent(lines.join('\n'))}`;
}

/** Meta keywords for book pages (replaces the furniture keywords from layout.tsx). */
export const BOOK_KEYWORDS = [
  'used books UAE',
  'second hand books Dubai',
  'used books Sharjah',
  'used books Ajman',
  'cheap books UAE',
  'buy used books online UAE',
  'كتب مستعملة',
  'كتب مستعملة الإمارات',
  'Bufaisal books',
];

// ---------------------------------------------------------------------
// Orders (migration 027) — checkout holds books for BOOK_HOLD_HOURS
// ---------------------------------------------------------------------

/** Clean a shelf/box code: trimmed, upper-case, max 30 chars, or null. */
export function cleanShelfLocation(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.replace(/\s+/g, ' ').trim().toUpperCase().slice(0, 30);
  return t || null;
}

export const BOOK_HOLD_HOURS = 12;

/** Loose UAE mobile check: 05XXXXXXXX, 5XXXXXXXX or +9715XXXXXXXX. */
export function normalizeUaeMobile(raw: string): string | null {
  const d = raw.replace(/[^0-9+]/g, '');
  const m = d.match(/^(?:\+?971|00971|0)?(5\d{8})$/);
  return m ? `+971${m[1]}` : null;
}
