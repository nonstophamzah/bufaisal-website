// Faisal Books — suggested price + popularity (launch spec, 2026-12-12).
//
// PURE and client-safe: the upload screen, the AI job, admin Pending and the
// admin "Test an ISBN" tool all run this same function, so a suggestion can
// never differ between screens.
//
// Rule order (spec §6): keep-in-store check → base tier from condition/type
// → popular bump (+1 tier) → caps (children's max 15, max 50% of new price,
// max without approval). The uploader can always change the price; anything
// over a cap is flagged for admin approval (needsApproval) and is excluded
// from "Approve all".

export type BookFormat = 'Paperback' | 'Hardcover' | 'Mass Market';

export interface PricingSettings {
  maxWithoutApproval: number;
  popular: { enabled: boolean; minGoogleRatings: number; minWantToRead: number };
}

export const DEFAULT_PRICING_SETTINGS: PricingSettings = {
  maxWithoutApproval: 40,
  popular: { enabled: false, minGoogleRatings: 1000, minWantToRead: 100 },
};

export interface BookFacts {
  condition: string; // 'New' | 'Excellent' | 'Good' | 'Fair'
  format: BookFormat | null;
  /** Our category names (AI-assigned / admin-corrected). Empty at upload time. */
  categories: string[];
  /** Raw subject strings from Google Books / Open Library. */
  lookupCategories: string[];
  title: string | null;
  /** Publisher (from the lookup) — used to spot textbooks. */
  publisher?: string | null;
  publishedDate: string | null;
  pageCount: number | null;
  language: string | null;
  /** New/list price in AED: lookup (AED only) or the sticker field. */
  listPriceAed: number | null;
  googleRatings: number | null;
  wantToRead: number | null;
  /** AI "widely known, in-demand title" verdict (book-ai.ts). null = not checked. */
  aiPopular?: boolean | null;
  aiPopularReason?: string | null;
  /** AI saw damage (possible_damage flag). */
  damaged?: boolean;
  now?: Date;
}

export type BookKind =
  | 'children_picture'
  | 'children_chapter'
  | 'young_adult'
  | 'textbook'
  | 'tech'
  | 'travel'
  | 'reference'
  | 'self_help_business'
  | 'general';

export interface PriceSuggestion {
  /** null = keep in store (not online). */
  price: number | null;
  keepInStore: boolean;
  /** One line for the uploader, e.g. "AED 20: Excellent paperback · Popular (+1 tier)". */
  reason: string;
  kind: BookKind;
  isArabic: boolean;
  /** Popular under the CURRENT thresholds — false while popularity is switched off. */
  popular: boolean;
  /** Would be popular if switched on (for the test tool / threshold tuning). */
  wouldBePopular: boolean;
  popularReason: string | null;
  ageYears: number | null;
}

const LADDER = [10, 15, 20, 25, 30, 35, 40];
const round5 = (x: number) => Math.round(x / 5) * 5;
const floor5 = (x: number) => Math.floor(x / 5) * 5;
const fmt = (n: number) => n.toLocaleString('en-US');

export function normalizeFormat(raw: string | null | undefined): BookFormat | null {
  if (!raw) return null;
  if (/mass[\s-]*market/i.test(raw)) return 'Mass Market';
  if (/hard\s*(cover|back)|hardbound|library binding/i.test(raw)) return 'Hardcover';
  if (/paper\s*back|soft\s*cover|trade paper/i.test(raw)) return 'Paperback';
  return null;
}

export function bookAgeYears(publishedDate: string | null, now = new Date()): number | null {
  const m = publishedDate?.match(/(1[5-9]\d\d|20\d\d)/);
  if (!m) return null;
  const age = now.getFullYear() - Number(m[1]);
  return age >= 0 ? age : 0;
}

const ARABIC_RE = /[؀-ۿ]/;

const ACADEMIC_PUBLISHER_RE =
  /pearson|mcgraw|wiley|cengage|elsevier|benjamin[\s-]*cummings|prentice[\s-]*hall|addison[\s-]*wesley|wolters|kluwer|jones (&|and) bartlett|saunders|thieme|mosby|lippincott|w\. ?h\. ?freeman|sinauer|garland science|cambridge university press|oxford university press|springer/i;

export function detectKind(f: BookFacts): BookKind {
  const cats = f.categories;
  const subj = f.lookupCategories.join(' | ');
  const title = f.title ?? '';
  if (/encyclop|reader'?s digest|condensed books?|\bmagazine\b/i.test(title) || /encyclop/i.test(subj)) return 'reference';
  if (cats.includes('Textbooks & Education') || /textbook|study aids/i.test(subj)) return 'textbook';
  // Academic publisher + a big book or an "Nth edition" → textbook. Google
  // files most textbooks under plain subjects ("Science"), so the category
  // alone misses them (test report 2026-12-13: Campbell Biology).
  if (
    ACADEMIC_PUBLISHER_RE.test(f.publisher ?? '') &&
    ((f.pageCount ?? 0) >= 500 || /\b\d+(st|nd|rd|th) ed(ition)?\b/i.test(title))
  ) {
    return 'textbook';
  }
  if (/computers?|technology|programming/i.test(subj) || /\b(python|javascript|java|excel|windows \d|microsoft|programming|c\+\+|sql)\b/i.test(title)) return 'tech';
  if (/\btravel\b/i.test(subj) || /lonely planet|rough guide|travel guide|fodor'?s|dk eyewitness/i.test(title)) return 'travel';
  if (cats.includes("Children's Books") || /juvenile (fiction|nonfiction)/i.test(subj)) {
    return f.pageCount !== null && f.pageCount <= 48 ? 'children_picture' : 'children_chapter';
  }
  if (cats.includes('Young Adult') || /young adult/i.test(subj)) return 'young_adult';
  if (cats.includes('Self-Help') || cats.includes('Business & Money') || /self-help|business|economics/i.test(subj)) {
    return 'self_help_business';
  }
  return 'general';
}

/**
 * Popular = Open Library want-to-read >= threshold OR Google ratings >=
 * threshold OR the AI says the title is widely known (2026-12-13). The
 * reason names which signal(s) triggered it. Arabic / regional books have no
 * catalogue popularity data, so only the AI signal can flag them.
 */
function popularity(f: BookFacts, s: PricingSettings, isArabic: boolean) {
  const parts: string[] = [];
  if (!isArabic) {
    const g = f.googleRatings ?? 0;
    const w = f.wantToRead ?? 0;
    if (w >= s.popular.minWantToRead) parts.push(`Open Library: ${fmt(w)} want-to-reads`);
    if (g >= s.popular.minGoogleRatings) parts.push(`Google: ${fmt(g)} ratings`);
  }
  if (f.aiPopular === true) parts.push(`AI: ${f.aiPopularReason || 'widely known title'}`);
  return { would: parts.length > 0, reason: parts.length ? parts.join(' + ') : null };
}

const GRADE_WORD: Record<string, string> = { New: 'New / sealed', Excellent: 'Excellent', Good: 'Good', Fair: 'Fair' };

export function suggestBookPrice(f: BookFacts, s: PricingSettings = DEFAULT_PRICING_SETTINGS): PriceSuggestion {
  const kind = detectKind(f);
  const age = bookAgeYears(f.publishedDate, f.now);
  const isArabic =
    f.language === 'ar' || f.categories.includes('Arabic Books') || ARABIC_RE.test(f.title ?? '');
  const pop = popularity(f, s, isArabic);
  const popular = s.popular.enabled && pop.would;
  const base = { kind, isArabic, popular, wouldBePopular: pop.would, popularReason: pop.reason, ageYears: age };
  const list = f.listPriceAed && f.listPriceAed > 0 ? f.listPriceAed : null;
  const children = kind === 'children_picture' || kind === 'children_chapter';
  const fmtWord = f.format === 'Hardcover' ? 'hardcover' : f.format === 'Mass Market' ? 'mass-market paperback' : 'paperback';

  // 1. Keep in store. Unknown publication date never triggers the age rule.
  const old = age !== null && age > 5;
  let keep: string | null = null;
  if (f.damaged) keep = 'damaged';
  else if (kind === 'reference') keep = 'encyclopedia / condensed / magazine';
  else if (kind === 'textbook' && old) keep = `textbook edition ${age} years old`;
  else if (kind === 'tech' && old) keep = `computing/tech book ${age} years old`;
  else if (kind === 'travel' && old) keep = `travel guide ${age} years old`;
  if (keep) return { ...base, price: null, keepInStore: true, reason: `Keep in store: ${keep}` };

  // 2. Base tier.
  const why: string[] = [];
  let price: number;
  if (f.condition === 'New') {
    if (list) {
      price = Math.min(40, Math.max(30, round5(list * 0.5)));
      why.push(`New / sealed, 50% of AED ${list}`);
    } else {
      price = 30;
      why.push('New / sealed (no new price — add the sticker price)');
    }
  } else if (kind === 'textbook' && list) {
    price = Math.max(10, round5(list * 0.3));
    why.push(`Textbook ${age !== null ? `(${age} yrs) ` : ''}30% of AED ${list}`);
  } else if (f.condition === 'Fair') {
    price = 10;
    why.push('Fair condition');
  } else if (kind === 'children_picture') {
    price = 10;
    why.push("Children's picture book");
  } else if (kind === 'children_chapter') {
    price = 15;
    why.push("Children's chapter book");
  } else if (kind === 'young_adult') {
    price = 15;
    why.push(`Young Adult, ${GRADE_WORD[f.condition] ?? f.condition}`);
  } else if (f.format === 'Mass Market') {
    price = 10;
    why.push('Mass-market paperback');
  } else {
    const recent = age !== null && age <= 3;
    if (f.condition === 'Excellent' && f.format === 'Hardcover') price = recent ? 30 : 25;
    else if (recent) price = 25;
    else if (f.condition === 'Excellent') price = 20;
    else price = 15;
    // No "low popularity → AED 10" rule: removed 2026-12-13 after the ISBN
    // test report showed Open Library can match the wrong record (Rich Dad
    // Poor Dad: 4 want-to-reads), which would have dropped a bestseller to 10.
    why.push(`${GRADE_WORD[f.condition] ?? f.condition} ${fmtWord}${recent ? `, published ${age === 0 ? 'this year' : `${age} yr${age === 1 ? '' : 's'} ago`}` : ''}`);
  }

  // 3. Popular bump (+1 tier).
  if (popular) {
    const next = LADDER.find((t) => t > price);
    if (next) price = next;
    why.push('Popular (+1 tier)');
  }

  // 4. Caps.
  if (children && price > 15) {
    price = 15;
    why.push("children's cap 15");
  }
  if (list && f.condition !== 'New' && price > list * 0.5) {
    price = Math.max(5, floor5(list * 0.5));
    why.push(`capped at 50% of AED ${list}`);
  }
  if (price > s.maxWithoutApproval) {
    price = s.maxWithoutApproval;
    why.push(`capped at ${s.maxWithoutApproval}`);
  }

  return { ...base, price, keepInStore: false, reason: `AED ${price}: ${why.join(' · ')}` };
}

/**
 * Reasons a chosen price needs an admin's OK (empty = fine). Approve all
 * skips any book with a reason here.
 */
export function priceNeedsApproval(
  price: number,
  f: Pick<BookFacts, 'listPriceAed' | 'condition'> & { kind: BookKind },
  s: PricingSettings = DEFAULT_PRICING_SETTINGS
): string[] {
  const out: string[] = [];
  if (price > s.maxWithoutApproval) out.push(`Price over AED ${s.maxWithoutApproval}`);
  if ((f.kind === 'children_picture' || f.kind === 'children_chapter') && price > 15) out.push("Children's book over AED 15");
  if (f.listPriceAed && f.listPriceAed > 0 && f.condition !== 'New' && price > f.listPriceAed * 0.5) {
    out.push(`More than 50% of the new price (AED ${f.listPriceAed})`);
  }
  return out;
}

// ── Delivery fees ──

export interface DeliverySettings {
  fees: Record<string, number>;
  freeThreshold: number;
}

export const DEFAULT_DELIVERY_SETTINGS: DeliverySettings = {
  fees: {
    Ajman: 20, Sharjah: 25, Dubai: 25, 'Abu Dhabi': 25, 'Al Ain': 25,
    'Umm Al Quwain': 25, 'Ras Al Khaimah': 25, Fujairah: 25,
  },
  freeThreshold: 200,
};

/** Delivery fee in AED. Pickup and orders at/over the threshold are free. null = emirate not chosen / unknown. */
export function deliveryFee(
  method: 'delivery' | 'pickup' | null,
  emirate: string | null | undefined,
  subtotal: number,
  d: DeliverySettings = DEFAULT_DELIVERY_SETTINGS
): number | null {
  if (method === 'pickup') return 0;
  if (method !== 'delivery' || !emirate) return null;
  if (subtotal >= d.freeThreshold) return 0;
  const fee = d.fees[emirate];
  return typeof fee === 'number' && fee >= 0 ? fee : null;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Build pricing facts from a book_items row (admin_* ?? ai_* ?? lookup_*). */
export function factsFromBookRow(row: any, now?: Date): BookFacts {
  const cats = (row.admin_categories?.length ? row.admin_categories : null) ?? (row.ai_categories?.length ? row.ai_categories : null) ?? [];
  return {
    condition: row.admin_condition_grade ?? row.worker_condition_grade,
    format: normalizeFormat(row.worker_format ?? row.lookup_format ?? row.ai_format),
    categories: cats,
    lookupCategories: row.lookup_categories ?? [],
    title: row.admin_title ?? row.ai_title ?? row.lookup_title ?? null,
    publisher: row.lookup_publisher ?? null,
    publishedDate: row.lookup_published_date ?? null,
    pageCount: row.lookup_page_count ?? null,
    language: row.ai_language ?? row.lookup_language ?? null,
    listPriceAed: row.worker_list_price_aed ?? (row.lookup_list_price_aed != null ? Number(row.lookup_list_price_aed) : null),
    googleRatings: row.lookup_ratings_count ?? null,
    wantToRead: row.lookup_want_to_read ?? null,
    aiPopular: row.ai_popular ?? null,
    aiPopularReason: row.ai_popular_reason ?? null,
    damaged: Array.isArray(row.ai_flags) && row.ai_flags.includes('possible_damage'),
    now,
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */
