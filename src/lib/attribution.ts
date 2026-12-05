/**
 * First-touch source attribution for WhatsApp leads.
 *
 * Problem this solves: a shopper lands from a Meta ad or Google, leaves,
 * comes back later through a WhatsApp/respond.io link, and Google Analytics
 * records them as "Direct". Every negotiate chat then looks the same in
 * respond.io, so nobody can tell which channel brought the buyer.
 *
 * Fix: on the first public page view, classify where the visitor came from
 * (UTM tags, Google/Meta click IDs, referrer) into a short code, keep it in a
 * first-party cookie for 90 days, and append it to the WhatsApp pre-fill as
 * `Ref: <CODE>`. respond.io reads that line into a contact field.
 *
 * Rules:
 *  - FIRST touch wins. A later visit never overwrites a real source.
 *  - Exception: a stored weak touch (DIRECT, or WA = came back via a WhatsApp /
 *    respond.io link) is upgraded when a real source shows up later.
 *  - Our own WhatsApp loop (wa.me, l.wl.co, app.respond.io) is never treated
 *    as a real source — it is exactly the back-and-forth that inflates Direct.
 *
 * Pure classification lives in `classifyTouch()` (unit-tested). Browser-only
 * helpers (`captureFirstTouch`, `getStoredTouch`) touch document.cookie and
 * must only run client-side.
 */

export const REF_CODES = [
  'FB-AD',  // Meta ad (utm_source facebook/fb/meta + paid medium)
  'IG-AD',  // Meta ad tagged instagram/ig + paid medium
  'GG-AD',  // Google Ads (gclid/gbraid/wbraid, or utm google + paid medium)
  'FB',     // Facebook, paid/organic unknown (fbclid with no UTM, or referrer)
  'IG',     // Instagram (referrer or untagged UTM)
  'GG',     // Google organic search
  'SEARCH', // Other search engines (Bing, DuckDuckGo, Yahoo…)
  'AI',     // AI assistants (ChatGPT, Perplexity, Gemini, Copilot, Claude)
  'TT',     // TikTok
  'AD',     // Some other paid source with UTM tags
  'REF',    // Any other website linking to us
  'WA',     // Came in via a WhatsApp / respond.io link (weak)
  'DIRECT', // No source at all (weak)
] as const;

export type RefCode = (typeof REF_CODES)[number];

/**
 * Short, customer-meaningless code appended to the item link in the WhatsApp
 * draft as `?s=<code>` (customers see the message, so no readable "Ref:" line).
 * respond.io's "Lead Source Capture" workflow matches `?s=<code>` and stores the
 * full RefCode on the contact. All codes are exactly 2 chars so no code is a
 * substring of another ("contains" matching). Change one here → change the
 * matching branch in respond.io too.
 */
export const REF_SHORT: Record<RefCode, string> = {
  'FB-AD': 'fa',
  'IG-AD': 'ia',
  'GG-AD': 'ga',
  FB: 'fo',
  IG: 'io',
  GG: 'go',
  SEARCH: 'so',
  AI: 'lm',
  TT: 'to',
  AD: 'oa',
  REF: 'rf',
  WA: 'wl',
  DIRECT: 'dr',
};

export interface Touch {
  code: RefCode;
  source?: string;
  medium?: string;
  campaign?: string;
  content?: string;
  landing?: string;
  ts?: number;
}

const WEAK_CODES: ReadonlySet<RefCode> = new Set<RefCode>(['DIRECT', 'WA']);

export const ATTRIBUTION_COOKIE = 'bf_src';
const MAX_AGE_SECONDS = 60 * 60 * 24 * 90; // 90 days
const MAX_FIELD = 100;

const PAID_MEDIUM = /^(cpc|ppc|paid.*|paidsocial|paid_social|cpm|display|retargeting)$/i;

function clip(v: string | null | undefined): string | undefined {
  if (!v) return undefined;
  const t = v.trim();
  return t ? t.slice(0, MAX_FIELD) : undefined;
}

function hostOf(referrer: string): string | null {
  try {
    return new URL(referrer).hostname.toLowerCase();
  } catch {
    return null;
  }
}

function isHost(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

const AI_HOSTS = ['chatgpt.com', 'chat.openai.com', 'perplexity.ai', 'gemini.google.com', 'copilot.microsoft.com', 'copilot.com', 'claude.ai'];
const AI_SOURCES = ['chatgpt', 'openai', 'perplexity', 'gemini', 'copilot', 'claude'];
const WA_HOSTS =['wa.me', 'whatsapp.com', 'l.wl.co', 'wl.co', 'respond.io'];
const OWN_HOSTS = ['bufaisal.ae'];

function codeFromUtmSource(source: string, paid: boolean): RefCode {
  const s = source.toLowerCase();
  if (s === 'google' || s === 'adwords' || s === 'googleads') return paid ? 'GG-AD' : 'GG';
  if (s === 'facebook' || s === 'fb' || s === 'meta' || s === 'facebook.com') return paid ? 'FB-AD' : 'FB';
  if (s === 'instagram' || s === 'ig' || s === 'instagram.com') return paid ? 'IG-AD' : 'IG';
  if (s === 'tiktok' || s === 'tiktok.com') return 'TT';
  if (s === 'whatsapp' || s === 'wa' || s === 'respond.io') return 'WA';
  if (AI_SOURCES.includes(s) || AI_HOSTS.includes(s)) return 'AI';
  return paid ? 'AD' : 'REF';
}

function codeFromReferrer(host: string): RefCode | null {
  if (OWN_HOSTS.some((d) => isHost(host, d))) return null; // internal navigation
  if (AI_HOSTS.some((d) => isHost(host, d))) return 'AI'; // before google.* (gemini.google.com)
  if (WA_HOSTS.some((d) => isHost(host, d))) return 'WA';
  if (/(^|\.)google\.[a-z.]+$/.test(host)) return 'GG';
  if (['bing.com', 'duckduckgo.com', 'yahoo.com', 'yandex.com', 'ecosia.org', 'brave.com'].some((d) => isHost(host, d))) return 'SEARCH';
  if (['facebook.com', 'fb.com', 'fb.me'].some((d) => isHost(host, d))) return 'FB';
  if (isHost(host, 'instagram.com')) return 'IG';
  if (isHost(host, 'tiktok.com')) return 'TT';
  return 'REF';
}

/**
 * Classify one page view. `search` is location.search, `referrer` is
 * document.referrer, `pathname` is the landing path. Pure — no globals.
 */
export function classifyTouch(search: string, referrer: string, pathname = '/'): Touch {
  const p = new URLSearchParams(search);
  const source = clip(p.get('utm_source'));
  const medium = clip(p.get('utm_medium'));
  const campaign = clip(p.get('utm_campaign'));
  const content = clip(p.get('utm_content'));
  const landing = clip(pathname);
  const base = { source, medium, campaign, content, landing };

  if (p.get('gclid') || p.get('gbraid') || p.get('wbraid')) {
    return { ...base, code: 'GG-AD', source: source ?? 'google', medium: medium ?? 'cpc' };
  }
  if (source) {
    const paid = !!medium && PAID_MEDIUM.test(medium);
    return { ...base, code: codeFromUtmSource(source, paid) };
  }
  if (p.get('fbclid')) {
    return { ...base, code: 'FB', source: 'facebook' };
  }
  const host = referrer ? hostOf(referrer) : null;
  if (host) {
    const code = codeFromReferrer(host);
    if (code) return { ...base, code, source: host };
    return { ...base, code: 'DIRECT' }; // internal navigation carries no new source
  }
  return { ...base, code: 'DIRECT' };
}

/**
 * Decide what to store given what is already stored. First real touch wins;
 * a weak stored touch (DIRECT / WA) is upgraded by any real one.
 */
export function mergeTouch(stored: Touch | null, incoming: Touch): Touch {
  if (!stored) return incoming;
  if (WEAK_CODES.has(stored.code) && !WEAK_CODES.has(incoming.code)) return incoming;
  return stored;
}

export function isRefCode(v: unknown): v is RefCode {
  return typeof v === 'string' && (REF_CODES as readonly string[]).includes(v);
}

export function parseTouch(raw: string | undefined | null): Touch | null {
  if (!raw) return null;
  try {
    const t = JSON.parse(decodeURIComponent(raw)) as Partial<Touch>;
    if (!t || !isRefCode(t.code)) return null;
    return {
      code: t.code,
      source: clip(t.source),
      medium: clip(t.medium),
      campaign: clip(t.campaign),
      content: clip(t.content),
      landing: clip(t.landing),
      ts: typeof t.ts === 'number' ? t.ts : undefined,
    };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- browser only

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const hit = document.cookie.split('; ').find((c) => c.startsWith(`${name}=`));
  return hit ? hit.slice(name.length + 1) : null;
}

export function getStoredTouch(): Touch | null {
  return parseTouch(readCookie(ATTRIBUTION_COOKIE));
}

/** Classify the current page view and persist it (first touch wins). */
export function captureFirstTouch(): Touch | null {
  if (typeof window === 'undefined') return null;
  const incoming = classifyTouch(window.location.search, document.referrer, window.location.pathname);
  const stored = getStoredTouch();
  const next = mergeTouch(stored, incoming);
  if (next !== stored) {
    const value = encodeURIComponent(JSON.stringify({ ...next, ts: Date.now() }));
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${ATTRIBUTION_COOKIE}=${value}; Max-Age=${MAX_AGE_SECONDS}; Path=/; SameSite=Lax${secure}`;
  }
  return next;
}

/** The ref code for the WhatsApp pre-fill. Falls back to DIRECT. */
export function getRefCode(): RefCode {
  return getStoredTouch()?.code ?? 'DIRECT';
}
