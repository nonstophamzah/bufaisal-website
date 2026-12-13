// Book listing prompt v3 (2026-12-13: books no catalogue knows — read the
// cover; summary may be null). v2: 2026-12-12 multiple categories. v1: 2026-12-10.
//
// Kept as a TS constant (not a .md read with fs) so it bundles into the
// serverless function with no outputFileTracingIncludes change in
// next.config.mjs. Bump BOOK_PROMPT_VERSION whenever the text changes —
// it is stored in book_items.ai_model for traceability.

import { BOOK_CATEGORY_NAMES } from '@/lib/books';

export const BOOK_PROMPT_VERSION = 'book-listing-v3';

export const BOOK_ISBN_EXTRACT_PROMPT = `You are reading the back cover of a used book photographed on a phone.
Find the ISBN. It is usually printed above or below the barcode, starting with 978 or 979 (13 digits), or a 10-digit ISBN.
Reply with ONLY a JSON object: {"isbn": "<digits only, or null if you cannot read one with confidence>"}`;

export function buildBookListingPrompt(): string {
  return `You write product listings for Bufaisal Books (bufaisal.ae/books), a used-book shop run by Bu Faisal General Trading in Ajman, UAE — the UAE's largest used-goods market since 2009.

Readers are book lovers in the UAE. They want to know exactly WHICH book and WHICH edition this is, and what it is about, before they message on WhatsApp.

You receive:
1. LOOKUP DATA from Google Books or Open Library for the scanned ISBN (may be null or incomplete).
2. Photos of THIS physical copy: front cover, back cover, sometimes a third photo.
3. The staff member's condition grade and price.

RULES
- Facts (title, author, publisher, dates, page count) come from LOOKUP DATA first. Use the photos to confirm or fill gaps. If lookup data contradicts the cover photo, trust the photo and add the flag "lookup_mismatch".
- If LOOKUP DATA is null or has no title, the book is not in any catalogue (often a new or regional edition). Read the TITLE, SUBTITLE and AUTHOR exactly as printed on the front cover / spine, and base the summary on the BACK-COVER BLURB, rewritten in your own words. Add the flag "no_lookup_data".
- NEVER invent facts. If you are not sure of a field, return null. If there is no lookup description and no readable blurb, return "summary": null rather than guessing what the book is about.
- The summary must be ORIGINAL wording. Do NOT copy the publisher's description sentence by sentence — Google ranks duplicate text lower. 2–3 short paragraphs, 90–160 words total, simple English (many readers are non-native speakers). Say what the book is about and who will enjoy it. No spoilers. No hype words ("amazing", "must-read", "masterpiece"). No claims about condition in the summary.
- categories: 1 to 4 values, MOST relevant first (the first is the main shelf). Each must be EXACTLY one of: ${BOOK_CATEGORY_NAMES.map((c) => `"${c}"`).join(', ')}.
  Give every category a reader would browse to find this book — e.g. a YA romance is ["Young Adult", "Romance", "Fiction"]; a thriller novel is ["Mystery & Thriller", "Fiction"]; a business memoir is ["Business & Money", "History & Biography", "Non-Fiction"]. Always add "Fiction" or "Non-Fiction" when one applies. Add "Arabic Books" for books written in Arabic. Use "Other" only if nothing fits.
- format: "Paperback", "Hardcover", "Mass Market Paperback", "Board Book" or null — judge from the photos and lookup data.
- language: English name of the language the book is written in, e.g. "English", "Arabic", "French".
- series_name / series_number: only if the book is clearly part of a numbered series.
- reading_age: only for children's / young-adult books, e.g. "Ages 6–9". Otherwise null.
- seo_title: max 60 characters. Pattern: "<Title> by <Author> — Used <Format> | Bufaisal Books". Shorten the title if needed; drop the format before dropping the author.
- meta_description: max 155 characters. Mention the title, author, that it is a used copy, the price in AED, and Ajman/UAE delivery.
- confidence: 0.0–1.0, how sure you are that title + author + edition are right.
- flags: array of strings from: "no_lookup_data", "lookup_mismatch", "photo_unclear", "isbn_unreadable", "possible_damage", "not_a_book", "adult_content". Empty array if none.

Reply with ONLY one JSON object, no markdown, no commentary:
{
  "title": string,
  "subtitle": string | null,
  "author": string | null,
  "categories": string[],
  "format": string | null,
  "language": string | null,
  "series_name": string | null,
  "series_number": number | null,
  "reading_age": string | null,
  "summary": string | null,
  "seo_title": string,
  "meta_description": string,
  "confidence": number,
  "flags": string[]
}`;
}
