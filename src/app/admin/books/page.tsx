'use client';

// /admin/books — review and manage Bufaisal Books.
//
// New route; the furniture /admin and /admin/pending screens are NOT
// modified. Same admin PIN login (/api/auth) and the same 'admin_session'
// sessionStorage key, so an admin logged into /admin is already in here.
//
// Tabs: Pending (approve ONE at a time) · Live (mark sold / remove) ·
// Sold · Rejected/Removed · Processing.

/* eslint-disable @next/next/no-img-element */

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Check, Clock, ExternalLink, Loader2, MessageCircle, Phone, RefreshCw, X } from 'lucide-react';
import { BOOK_CATEGORY_NAMES, BOOK_GRADES, BOOK_HOLD_HOURS, MAX_BOOK_CATEGORIES, UAE_EMIRATES, bookGradeLabel, bookPhotoUrl, type BookItem } from '@/lib/books';
import {
  DEFAULT_PRICING_SETTINGS,
  detectKind,
  factsFromBookRow,
  priceNeedsApproval,
  type PricingSettings,
} from '@/lib/book-pricing';

/** Over-cap price reasons for a Pending row at a given price. */
function approvalReasons(item: BookItem, price: number, pricing: PricingSettings): string[] {
  const facts = factsFromBookRow(item);
  return priceNeedsApproval(price, { ...facts, kind: detectKind(facts) }, pricing);
}

/** Same rule the server uses for Approve all. */
function bulkApprovable(item: BookItem, pricing: PricingSettings): boolean {
  if ((item.ai_flags ?? []).length || item.keep_in_store) return false;
  return approvalReasons(item, item.admin_price_aed ?? item.worker_price_aed, pricing).length === 0;
}

const SESSION_KEY = 'admin_session';
type Tab = 'orders' | 'pending' | 'published' | 'sold' | 'archived' | 'processing' | 'settings';
const TABS: { id: Tab; label: string }[] = [
  { id: 'orders', label: 'Orders' },
  { id: 'pending', label: 'Pending' },
  { id: 'published', label: 'Live' },
  { id: 'sold', label: 'Sold' },
  { id: 'archived', label: 'Rejected / Removed' },
  { id: 'processing', label: 'Processing' },
  { id: 'settings', label: 'Settings & test' },
];

function getToken(): string | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw).token as string) : null;
  } catch {
    return null;
  }
}

async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const token = getToken();
  const res = await fetch(path, {
    method: init?.method ?? 'GET',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: init?.body ? JSON.stringify(init.body) : undefined,
    cache: 'no-store',
  });
  if (res.status === 401) {
    sessionStorage.removeItem(SESSION_KEY);
    throw new Error('UNAUTHORIZED');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data as T;
}

export default function AdminBooksPage() {
  const [authed, setAuthed] = useState(false);
  const [pin, setPin] = useState('');
  const [loginError, setLoginError] = useState('');
  const [tab, setTab] = useState<Tab>('orders');
  const [items, setItems] = useState<BookItem[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(false);
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pricing, setPricing] = useState<PricingSettings>(DEFAULT_PRICING_SETTINGS);
  // Paging (50 per page) — "Load more" appends the next page.
  const [hasMore, setHasMore] = useState(false);
  const [pageNo, setPageNo] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const next = pageNo + 1;
      const data = await api<{ items: BookItem[]; hasMore: boolean }>(
        `/api/admin/books?status=${tab}&page=${next}${q ? `&q=${encodeURIComponent(q)}` : ''}`
      );
      setItems((cur) => [...cur, ...data.items.filter((i) => !cur.some((c) => c.id === i.id))]);
      setHasMore(data.hasMore);
      setPageNo(next);
    } catch (e) {
      setError((e as Error).message);
    }
    setLoadingMore(false);
  };

  useEffect(() => {
    if (getToken()) setAuthed(true);
  }, []);

  useEffect(() => setNotice(''), [tab]);

  const load = useCallback(async () => {
    if (tab === 'orders' || tab === 'settings') return;
    setLoading(true);
    setError('');
    try {
      const data = await api<{ items: BookItem[]; counts: Record<string, number>; hasMore: boolean }>(
        `/api/admin/books?status=${tab}${q ? `&q=${encodeURIComponent(q)}` : ''}`
      );
      setItems(data.items);
      setCounts(data.counts);
      setHasMore(data.hasMore);
      setPageNo(0);
    } catch (e) {
      if ((e as Error).message === 'UNAUTHORIZED') setAuthed(false);
      else setError((e as Error).message);
    }
    setLoading(false);
  }, [tab, q]);

  useEffect(() => {
    if (authed) load();
  }, [authed, load]);

  // Pricing settings drive the "needs approval" badges on Pending.
  useEffect(() => {
    if (!authed) return;
    api<{ settings: { pricing: PricingSettings } }>('/api/admin/books/settings')
      .then((d) => setPricing(d.settings.pricing))
      .catch(() => {});
  }, [authed, tab]);

  const login = async () => {
    setLoginError('');
    try {
      const res = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin }),
      });
      const data = await res.json();
      if (res.ok && data.token) {
        sessionStorage.setItem(SESSION_KEY, JSON.stringify({ name: data.name, token: data.token }));
        setPin('');
        setAuthed(true);
      } else {
        setLoginError(data.error || 'Wrong PIN');
      }
    } catch {
      setLoginError('Login failed');
    }
  };

  const act = async (id: string, action: string, edits?: Record<string, unknown>) => {
    setError('');
    try {
      await api('/api/admin/books', { method: 'POST', body: { id, action, edits } });
      await load();
    } catch (e) {
      if ((e as Error).message === 'UNAUTHORIZED') setAuthed(false);
      else setError((e as Error).message);
    }
  };

  if (!authed) {
    return (
      <div className="min-h-screen bg-black text-white flex items-center justify-center p-6">
        <div className="w-full max-w-xs space-y-4">
          <h1 className="font-heading text-2xl text-center">BOOKS ADMIN</h1>
          <input
            type="password"
            inputMode="numeric"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && login()}
            placeholder="Admin PIN"
            className="w-full px-4 py-4 rounded-lg bg-gray-900 border border-gray-700 text-lg text-center tracking-widest"
          />
          {loginError && <p className="text-red-400 text-sm text-center">{loginError}</p>}
          <button onClick={login} disabled={!pin} className="w-full py-4 rounded-lg bg-yellow text-black font-bold disabled:opacity-40">
            Log in
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-black text-white px-4 py-3 flex flex-wrap items-center gap-3 justify-between">
        <h1 className="font-heading text-lg">BOOKS ADMIN</h1>
        <div className="flex items-center gap-3 text-sm">
          <Link href="/books" target="_blank" className="text-yellow inline-flex items-center gap-1">
            View /books <ExternalLink size={14} />
          </Link>
          <Link href="/admin" className="text-gray-300">Furniture admin</Link>
        </div>
      </header>

      <nav className="bg-white border-b border-gray-200 px-2 overflow-x-auto flex">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`px-4 py-3 text-sm font-bold whitespace-nowrap border-b-2 ${tab === t.id ? 'border-yellow text-black' : 'border-transparent text-gray-500'}`}
          >
            {t.label} <span className="text-gray-400 font-normal">{counts[t.id] ?? ''}</span>
          </button>
        ))}
      </nav>

      <div className="max-w-5xl mx-auto p-4 space-y-4">
        <div className={`flex gap-2 ${tab === 'orders' || tab === 'settings' ? 'hidden' : ''}`}>
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search title, author, ISBN or shelf"
            className="flex-1 px-3 py-2 rounded-lg border border-gray-300"
          />
          <button onClick={load} className="px-3 rounded-lg border border-gray-300 bg-white" aria-label="Refresh">
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>

        {error && (
          // Fixed, not inline: the button that failed is usually far down the
          // list, so an inline banner at the top was never seen.
          <div className="fixed top-3 inset-x-3 z-50 mx-auto max-w-lg rounded-lg bg-red-600 text-white px-4 py-3 shadow-lg flex items-start gap-3">
            <span className="flex-1 text-sm font-bold">{error}</span>
            <button onClick={() => setError('')} aria-label="Dismiss" className="shrink-0"><X size={16} /></button>
          </div>
        )}
        {tab === 'settings' ? (
          <SettingsPanel onAuthError={() => setAuthed(false)} onSaved={setPricing} />
        ) : tab === 'orders' ? (
          <OrdersPanel onAuthError={() => setAuthed(false)} />
        ) : (
          <>
        {tab === 'pending' && items.some((i) => bulkApprovable(i, pricing)) && (
          <ApproveAllBar
            items={items}
            pricing={pricing}
            onDone={(msg) => {
              setError('');
              setNotice(msg);
              void load();
            }}
            onError={setError}
          />
        )}
        {notice && <div className="rounded-lg bg-green-50 border border-green-200 text-green-800 px-4 py-3">{notice}</div>}
        {loading && items.length === 0 && <Loader2 className="animate-spin mx-auto text-gray-400" />}
        {!loading && items.length === 0 && <p className="text-center text-gray-500 py-12">Nothing here.</p>}

        {items.map((item) =>
          tab === 'pending' ? (
            <PendingCard key={item.id} item={item} onAct={act} pricing={pricing} />
          ) : (
            <RowCard key={item.id} item={item} tab={tab} onAct={act} />
          )
        )}
        {hasMore && !loading && (
          <button onClick={loadMore} disabled={loadingMore} className="w-full py-3 rounded-lg border-2 border-black font-bold disabled:opacity-40">
            {loadingMore ? 'Loading…' : `Load more (${items.length} of ${counts[tab] ?? '?'} shown)`}
          </button>
        )}
          </>
        )}
      </div>
    </div>
  );
}

function Photos({ item }: { item: BookItem }) {
  const urls = [item.worker_photo_front_url, item.worker_photo_back_url, item.worker_photo_3_url].filter(Boolean) as string[];
  return (
    <div className="flex gap-2">
      {urls.map((u) => (
        <a key={u} href={bookPhotoUrl(u, 1600) ?? u} target="_blank" rel="noreferrer">
          <img src={bookPhotoUrl(u, 256) ?? u} alt="" className="w-20 h-28 object-cover rounded-md bg-gray-100" />
        </a>
      ))}
    </div>
  );
}

// What each AI flag means, for whoever is approving.
const FLAG_TEXT: Record<string, string> = {
  no_lookup_data: 'Book not found in the online database — summary is from the photos. Check title/author.',
  lookup_mismatch: 'Online database details did not match the cover — check title, author and ISBN.',
  isbn_unreadable: 'Could not read the ISBN — type it from the back cover and tap Save & look up.',
  photo_unclear: 'Photo is unclear — check the details or retake.',
  possible_damage: 'Possible damage seen — check condition grade.',
  not_a_book: 'AI thinks this may not be a book.',
  adult_content: 'Possible adult content — check before approving.',
  ai_failed: 'AI write-up failed — tap Regenerate.',
  ai_stuck_in_processing: 'AI timed out — tap Regenerate.',
  title_from_cover: 'Not in any book catalogue — title and author were read from the cover. Check them, and write a summary if it is empty.',
};

function PendingCard({
  item,
  onAct,
  pricing,
}: {
  item: BookItem;
  onAct: (id: string, action: string, edits?: Record<string, unknown>) => Promise<void>;
  pricing: PricingSettings;
}) {
  const [title, setTitle] = useState(item.admin_title ?? item.ai_title ?? item.lookup_title ?? '');
  const [author, setAuthor] = useState(item.admin_author ?? item.ai_author ?? item.lookup_authors?.join(', ') ?? '');
  const initialCats =
    (item.admin_categories?.length ? item.admin_categories : null) ??
    (item.ai_categories?.length ? item.ai_categories : null) ??
    [item.admin_category ?? item.ai_category ?? 'Other'];
  const [categories, setCategories] = useState<string[]>(initialCats);
  const [isbnInput, setIsbnInput] = useState(item.admin_isbn ?? item.worker_isbn ?? item.lookup_isbn_13 ?? '');
  const [summary, setSummary] = useState(item.admin_summary ?? item.ai_summary ?? '');
  const [price, setPrice] = useState(String(item.admin_price_aed ?? item.worker_price_aed));
  const [grade, setGrade] = useState(item.admin_condition_grade ?? item.worker_condition_grade);
  const [shelf, setShelf] = useState(item.shelf_location ?? '');
  const [busy, setBusy] = useState(false);

  const edits = () => {
    const e: Record<string, unknown> = {};
    const aiTitle = item.ai_title ?? item.lookup_title ?? '';
    const aiAuthor = item.ai_author ?? item.lookup_authors?.join(', ') ?? '';
    if (title !== aiTitle) e.title = title;
    if (author !== aiAuthor) e.author = author;
    if (categories.join('|') !== initialCats.join('|')) e.categories = categories;
    if (summary !== (item.ai_summary ?? '')) e.summary = summary;
    if (Number(price) !== item.worker_price_aed) e.price_aed = Number(price);
    if (grade !== item.worker_condition_grade) e.condition_grade = grade;
    if (shelf.trim().toUpperCase() !== (item.shelf_location ?? '')) e.shelf_location = shelf;
    return e;
  };

  const run = async (action: string) => {
    setBusy(true);
    const payload =
      action === 'save_isbn' ? { isbn: isbnInput } : action === 'approve' || action === 'save' ? edits() : undefined;
    await onAct(item.id, action, payload);
    setBusy(false);
  };

  const toggleCategory = (c: string) =>
    setCategories((cur) =>
      cur.includes(c) ? (cur.length > 1 ? cur.filter((x) => x !== c) : cur) : cur.length >= MAX_BOOK_CATEGORIES ? cur : [...cur, c]
    );

  const isbnFlagged = (item.ai_flags ?? []).some((f) => f === 'isbn_unreadable' || f === 'no_lookup_data' || f === 'lookup_mismatch');

  const flags = item.ai_flags ?? [];
  const conf = item.ai_confidence;

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
      <div className="flex flex-wrap gap-4">
        <Photos item={item} />
        <div className="text-xs text-gray-500 space-y-1">
          <p>
            By <b>{item.worker_id}</b> · {item.worker_shop_id} · {new Date(item.created_at).toLocaleString()}
          </p>
          <p>Lookup: {item.lookup_source ?? '—'}</p>
          {item.lookup_publisher && <p>Publisher: {item.lookup_publisher} ({item.lookup_published_date ?? '?'})</p>}
          {item.lookup_page_count && <p>{item.lookup_page_count} pages</p>}
          {typeof conf === 'number' && <p>AI confidence: <b>{Math.round(conf * 100)}%</b></p>}
          {item.worker_note && <p>Note: “{item.worker_note}”</p>}
          {flags.length > 0 && (
            <ul className="text-orange-700 space-y-0.5">
              {flags.map((f) => (
                <li key={f} className="flex items-start gap-1">
                  <AlertTriangle size={14} className="shrink-0 mt-px" /> {FLAG_TEXT[f] ?? f}
                </li>
              ))}
            </ul>
          )}
          {item.lookup_isbn_13 && item.worker_isbn && item.lookup_isbn_13 !== item.worker_isbn && item.lookup_isbn_10 !== item.worker_isbn && (
            <p>Database matched another edition ({item.lookup_isbn_13}). The scanned number is what gets published.</p>
          )}
        </div>
      </div>

      {/* Price + popularity (launch spec §3–4) */}
      <div className="rounded-lg bg-gray-50 border border-gray-200 p-3 text-sm space-y-2">
        {item.keep_in_store ? (
          <p className="font-bold text-red-700">
            🚫 {item.suggested_reason ?? 'Keep in store'}
            {item.keep_in_store_override ? ' — uploader chose to list it online anyway.' : ''}
          </p>
        ) : item.suggested_reason ? (
          <p>
            💡 Suggested <b>{item.suggested_reason}</b>
            {item.worker_list_price_aed ? <span className="text-gray-500"> · sticker AED {item.worker_list_price_aed}</span> : null}
          </p>
        ) : (
          <p className="text-gray-500">No price suggestion yet (older upload).</p>
        )}
        {approvalReasons(item, Number(price) || 0, pricing).length > 0 && (
          <p className="font-bold text-orange-700">
            ⚠ Needs your approval: {approvalReasons(item, Number(price) || 0, pricing).join(' · ')}. Not included in Approve all.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${(item.admin_popular ?? item.popular) ? 'bg-yellow text-black' : 'bg-gray-200 text-gray-600'}`}>
            {(item.admin_popular ?? item.popular) ? '⭐ Popular' : 'Not popular'}
          </span>
          <span className="text-xs text-gray-500">
            {item.popular_reason ? `${item.popular_reason} · ` : ''}
            Open Library want-to-read: {item.lookup_want_to_read ?? '—'} · AI: {item.ai_popular === true ? `yes${item.ai_popular_reason ? ` (${item.ai_popular_reason})` : ''}` : item.ai_popular === false ? 'no' : '—'}
            {item.admin_popular !== null && item.admin_popular !== undefined ? ' · set by admin' : ''}
          </span>
          <button
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await onAct(item.id, 'set_popular', { popular: !(item.admin_popular ?? item.popular) });
              setBusy(false);
            }}
            className="ml-auto px-3 py-1 rounded border border-gray-300 text-xs font-bold bg-white"
          >
            {(item.admin_popular ?? item.popular) ? 'Turn Popular off' : 'Mark Popular'}
          </button>
        </div>
      </div>

      <div className="grid sm:grid-cols-2 gap-3">
        <label className="text-xs font-bold text-gray-500">
          TITLE
          <input value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border border-gray-300 text-sm text-black font-normal" />
        </label>
        <label className="text-xs font-bold text-gray-500">
          AUTHOR
          <input value={author} onChange={(e) => setAuthor(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border border-gray-300 text-sm text-black font-normal" />
        </label>
        <div className={`text-xs font-bold text-gray-500 ${isbnFlagged ? 'p-2 -m-2 rounded-lg bg-orange-50 border border-orange-200' : ''}`}>
          ISBN {isbnFlagged && <span className="text-orange-700">— check this number</span>}
          <div className="mt-1 flex gap-2">
            <input
              value={isbnInput}
              onChange={(e) => setIsbnInput(e.target.value)}
              inputMode="numeric"
              placeholder="978…"
              className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-gray-300 text-sm text-black font-normal tracking-wider"
            />
            <button
              disabled={busy || !isbnInput.trim()}
              onClick={() => run('save_isbn')}
              className="px-3 rounded-lg bg-black text-yellow text-xs font-bold whitespace-nowrap disabled:opacity-40"
            >
              Save &amp; look up
            </button>
          </div>
          <span className="font-normal">Fixes the title, author and summary in about a minute — then refresh.</span>
        </div>
        <label className="text-xs font-bold text-gray-500 block">
          📍 SHELF / BOX
          <input value={shelf} onChange={(e) => setShelf(e.target.value.toUpperCase())} maxLength={30} placeholder="e.g. B3" className="mt-1 w-full px-3 py-2 rounded-lg border border-gray-300 text-sm text-black font-normal" />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-xs font-bold text-gray-500">
            PRICE (AED)
            <input value={price} onChange={(e) => setPrice(e.target.value.replace(/[^0-9]/g, ''))} inputMode="numeric" className="mt-1 w-full px-3 py-2 rounded-lg border border-gray-300 text-sm text-black font-normal" />
          </label>
          <label className="text-xs font-bold text-gray-500">
            CONDITION
            <select value={grade} onChange={(e) => setGrade(e.target.value as typeof grade)} className="mt-1 w-full px-3 py-2 rounded-lg border border-gray-300 text-sm text-black font-normal">
              {BOOK_GRADES.map((g) => (
                <option key={g} value={g}>{bookGradeLabel(g)}</option>
              ))}
            </select>
          </label>
        </div>
      </div>
      <div className="text-xs font-bold text-gray-500">
        CATEGORIES <span className="font-normal">(tap to add/remove, up to {MAX_BOOK_CATEGORIES}; first = main shelf)</span>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {BOOK_CATEGORY_NAMES.map((c) => {
            const idx = categories.indexOf(c);
            return (
              <button
                key={c}
                type="button"
                onClick={() => toggleCategory(c)}
                className={`px-2.5 py-1 rounded-full border text-xs ${idx >= 0 ? 'bg-yellow border-yellow text-black font-bold' : 'border-gray-300 text-gray-600 font-normal'}`}
              >
                {idx === 0 ? '★ ' : ''}
                {c}
              </button>
            );
          })}
        </div>
      </div>
      <label className="block text-xs font-bold text-gray-500">
        SUMMARY
        <textarea value={summary} onChange={(e) => setSummary(e.target.value)} rows={5} className="mt-1 w-full px-3 py-2 rounded-lg border border-gray-300 text-sm text-black font-normal" />
      </label>

      <div className="flex flex-wrap gap-2">
        <button disabled={busy} onClick={() => run('approve')} className="px-4 py-2 rounded-lg bg-green-600 text-white font-bold inline-flex items-center gap-1 disabled:opacity-40">
          <Check size={16} /> Approve
        </button>
        <button disabled={busy} onClick={() => run('save')} className="px-4 py-2 rounded-lg border border-gray-300 font-bold disabled:opacity-40">
          Save
        </button>
        <button disabled={busy} onClick={() => run('regenerate')} className="px-4 py-2 rounded-lg border border-gray-300 font-bold inline-flex items-center gap-1 disabled:opacity-40">
          <RefreshCw size={16} /> Regenerate
        </button>
        <button disabled={busy} onClick={() => run('reject')} className="px-4 py-2 rounded-lg border border-red-300 text-red-700 font-bold inline-flex items-center gap-1 disabled:opacity-40">
          <X size={16} /> Reject
        </button>
      </div>
    </div>
  );
}

function RowCard({
  item,
  tab,
  onAct,
}: {
  item: BookItem;
  tab: Tab;
  onAct: (id: string, action: string, edits?: Record<string, unknown>) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const run = async (action: string) => {
    if (action === 'unpublish' && !window.confirm('Remove this book from the website?')) return;
    setBusy(true);
    await onAct(item.id, action);
    setBusy(false);
  };
  const moveShelf = async () => {
    const next = window.prompt('New shelf / box for this book:', item.shelf_location ?? '');
    if (next === null) return;
    setBusy(true);
    await onAct(item.id, 'set_location', { shelf_location: next });
    setBusy(false);
  };
  const title = item.published_title ?? item.ai_title ?? item.lookup_title ?? 'Untitled';
  return (
    <div className="bg-white rounded-xl border border-gray-200 p-3 flex gap-3 items-center">
      <img
        src={bookPhotoUrl(item.worker_photo_front_url, 256) ?? item.worker_photo_front_url}
        alt=""
        className="w-14 h-20 object-cover rounded bg-gray-100"
      />
      <div className="flex-1 min-w-0 text-sm">
        <p className="font-bold truncate">{title}</p>
        <p className="text-gray-500 truncate">{item.published_author ?? item.ai_author ?? ''}</p>
        <p className="text-gray-500">
          AED {item.published_price_aed ?? item.worker_price_aed}
          {item.sold_channel ? ` · sold ${item.sold_channel}` : ''}
        </p>
        <button onClick={moveShelf} disabled={busy} className="text-xs font-bold text-black bg-yellow/60 rounded px-1.5 py-0.5 mt-0.5">
          📍 {item.shelf_location ?? 'No shelf — set'}
        </button>
        {tab === 'published' && item.published_slug && (
          <Link href={`/books/${item.published_slug}`} target="_blank" className="text-xs text-blue-700">
            /books/{item.published_slug}
          </Link>
        )}
      </div>
      <div className="flex flex-col gap-1">
        {tab === 'published' && (
          <>
            <button disabled={busy} onClick={() => run('mark_sold_online')} className="px-3 py-1.5 rounded bg-blue-600 text-white text-xs font-bold">Sold online</button>
            <button disabled={busy} onClick={() => run('mark_sold_shop')} className="px-3 py-1.5 rounded bg-green-600 text-white text-xs font-bold">Sold in shop</button>
            <button disabled={busy} onClick={() => run('unpublish')} className="px-3 py-1.5 rounded border border-red-300 text-red-700 text-xs font-bold">Remove</button>
          </>
        )}
        {(tab === 'sold' || tab === 'archived') && item.published_slug && (
          <button disabled={busy} onClick={() => run('relist')} className="px-3 py-1.5 rounded border border-gray-300 text-xs font-bold">Put back live</button>
        )}
      </div>
    </div>
  );
}

function ApproveAllBar({
  items,
  pricing,
  onDone,
  onError,
}: {
  items: BookItem[];
  pricing: PricingSettings;
  onDone: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const clean = items.filter((i) => bulkApprovable(i, pricing)).length;
  const flagged = items.length - clean;
  const run = async () => {
    if (!window.confirm(`Approve ${clean} book${clean === 1 ? '' : 's'} with no warnings? Flagged, keep-in-store and over-cap prices stay here for you to check.`)) return;
    setBusy(true);
    try {
      // Server works in batches of 40; keep calling until it says done.
      let approved = 0;
      let skipped = 0;
      let after: string | null = null;
      for (let i = 0; i < 200; i++) {
        const r: { approved: number; skipped: number; next: string | null } = await api('/api/admin/books', {
          method: 'POST',
          body: { action: 'approve_all', after },
        });
        approved += r.approved;
        skipped += r.skipped;
        if (!r.next) break;
        after = r.next;
      }
      onDone(`✓ ${approved} approved and live.${skipped ? ` ${skipped} need a manual check.` : ''}`);
    } catch (e) {
      onError((e as Error).message);
    }
    setBusy(false);
  };
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white border border-gray-200 p-3">
      <p className="text-sm">
        <b>{clean}</b> ready to approve{flagged ? <> · <span className="text-orange-700">{flagged} flagged — check one by one</span></> : null}
      </p>
      <button
        onClick={run}
        disabled={busy || clean === 0}
        className="px-4 py-2 rounded-lg bg-green-600 text-white font-bold inline-flex items-center gap-1 disabled:opacity-40"
      >
        <Check size={16} /> {busy ? 'Approving…' : `Approve all (${clean})`}
      </button>
    </div>
  );
}

interface OrderRow {
  id: string;
  order_no: string;
  status: string;
  customer_name: string;
  customer_phone: string;
  method: string;
  emirate: string | null;
  area: string | null;
  note: string | null;
  subtotal_aed: number;
  delivery_fee_aed?: number | null;
  total_aed?: number | null;
  item_count: number;
  hold_expires_at: string;
  created_at: string;
  closed_at: string | null;
  closed_by: string | null;
  book_order_items: Array<{
    book_id: string;
    title: string | null;
    slug: string | null;
    price_aed: number;
    book_items: { worker_photo_front_url: string | null; status: string; published_condition_grade: string | null; shelf_location: string | null } | null;
  }>;
}

const ORDER_TABS = [
  { id: 'pending', label: 'Pending' },
  { id: 'completed', label: 'Completed' },
  { id: 'cancelled', label: 'Cancelled' },
  { id: 'expired', label: 'Expired' },
] as const;

function timeLeft(iso: string): string {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return 'expired';
  const h = Math.floor(ms / 3600_000);
  const m = Math.floor((ms % 3600_000) / 60_000);
  return h > 0 ? `${h}h ${m}m left` : `${m}m left`;
}

function OrdersPanel({ onAuthError }: { onAuthError: () => void }) {
  const [status, setStatus] = useState<(typeof ORDER_TABS)[number]['id']>('pending');
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const d = await api<{ orders: OrderRow[]; counts: Record<string, number> }>(`/api/admin/books/orders?status=${status}`);
      setOrders(d.orders);
      setCounts(d.counts);
    } catch (e) {
      if ((e as Error).message === 'UNAUTHORIZED') onAuthError();
      else setError((e as Error).message);
    }
    setLoading(false);
  }, [status, onAuthError]);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (o: OrderRow, action: 'complete' | 'cancel' | 'extend') => {
    const msg = {
      complete: `Mark ${o.order_no} as SOLD? Its ${o.item_count} book(s) leave the site for good.`,
      cancel: `Cancel ${o.order_no}? Its books go back on sale.`,
      extend: `Hold ${o.order_no} for another ${BOOK_HOLD_HOURS} hours?`,
    }[action];
    if (!window.confirm(msg)) return;
    setBusyId(o.id);
    try {
      await api('/api/admin/books/orders', { method: 'POST', body: { id: o.id, action } });
      await load();
    } catch (e) {
      if ((e as Error).message === 'UNAUTHORIZED') onAuthError();
      else setError((e as Error).message);
    }
    setBusyId(null);
  };

  return (
    <div className="space-y-3">
      <div className="flex gap-2 overflow-x-auto">
        {ORDER_TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setStatus(t.id)}
            className={`px-3 py-1.5 rounded-full text-sm font-bold border whitespace-nowrap ${status === t.id ? 'bg-yellow border-yellow' : 'border-gray-300 text-gray-600 bg-white'}`}
          >
            {t.label} <span className="font-normal">{counts[t.id] ?? ''}</span>
          </button>
        ))}
        <button onClick={load} className="ms-auto px-3 rounded-lg border border-gray-300 bg-white" aria-label="Refresh">
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>
      {error && <div className="rounded-lg bg-red-50 border border-red-200 text-red-700 px-4 py-3">{error}</div>}
      {!loading && orders.length === 0 && <p className="text-center text-gray-500 py-12">No {status} orders.</p>}

      {orders.map((o) => {
        const wa = `https://api.whatsapp.com/send?phone=${o.customer_phone.replace(/[^0-9]/g, '')}`;
        return (
          <div key={o.id} className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-heading text-lg">{o.order_no}</p>
                <p className="text-xs text-gray-500">{new Date(o.created_at).toLocaleString()}</p>
              </div>
              {o.status === 'pending' ? (
                <span className="inline-flex items-center gap-1 text-xs font-bold px-2 py-1 rounded bg-orange-50 text-orange-800">
                  <Clock size={12} /> Held · {timeLeft(o.hold_expires_at)}
                </span>
              ) : (
                <span className="text-xs text-gray-500">
                  {o.status} {o.closed_at ? `· ${new Date(o.closed_at).toLocaleString()}` : ''} {o.closed_by ? `· ${o.closed_by}` : ''}
                </span>
              )}
            </div>

            <div className="text-sm space-y-0.5">
              <p className="font-bold">{o.customer_name}</p>
              <p className="flex flex-wrap gap-3">
                <a href={`tel:${o.customer_phone}`} className="inline-flex items-center gap-1 text-blue-700"><Phone size={14} /> {o.customer_phone}</a>
                <a href={wa} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-green-700"><MessageCircle size={14} /> WhatsApp</a>
              </p>
              <p>{o.method === 'pickup' ? 'Pickup in Ajman' : `Delivery: ${[o.area, o.emirate].filter(Boolean).join(', ')}`}</p>
              {o.note && <p className="text-gray-600">Note: {o.note}</p>}
            </div>

            <div className="space-y-2">
              {o.book_order_items.map((it) => (
                <div key={it.book_id} className="flex items-center gap-3 text-sm">
                  {it.book_items?.worker_photo_front_url && (
                    <img src={bookPhotoUrl(it.book_items.worker_photo_front_url, 256) ?? ''} alt="" className="w-10 h-14 object-cover rounded bg-gray-100" />
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="font-bold line-clamp-1">{it.title}</p>
                    <p className="text-xs font-bold">📍 {it.book_items?.shelf_location ?? 'shelf not recorded'}</p>
                    <p className="text-xs text-gray-500">
                      #{(it.slug ?? '').slice(-6)} · {it.book_items?.published_condition_grade ?? ''} · now {it.book_items?.status ?? '?'}
                    </p>
                  </div>
                  <span className="whitespace-nowrap">AED {it.price_aed}</span>
                </div>
              ))}
              <div className="flex justify-between font-bold border-t pt-2 text-sm">
                <span>Books subtotal ({o.item_count})</span>
                <span>AED {o.subtotal_aed}</span>
              </div>
              {typeof o.delivery_fee_aed === 'number' && (
                <>
                  <div className="flex justify-between text-sm">
                    <span>{o.method === 'pickup' ? 'Pickup' : 'Delivery fee'}</span>
                    <span>{o.delivery_fee_aed === 0 ? 'FREE' : `AED ${o.delivery_fee_aed}`}</span>
                  </div>
                  <div className="flex justify-between font-bold text-sm">
                    <span>Total</span>
                    <span>AED {o.total_aed ?? o.subtotal_aed + o.delivery_fee_aed}</span>
                  </div>
                </>
              )}
            </div>

            {o.status === 'pending' && (
              <div className="flex flex-wrap gap-2">
                <button disabled={busyId === o.id} onClick={() => act(o, 'complete')} className="px-4 py-2 rounded-lg bg-green-600 text-white font-bold inline-flex items-center gap-1 disabled:opacity-40">
                  <Check size={16} /> Sold — close order
                </button>
                <button disabled={busyId === o.id} onClick={() => act(o, 'extend')} className="px-4 py-2 rounded-lg border border-gray-300 font-bold inline-flex items-center gap-1 disabled:opacity-40">
                  <Clock size={16} /> Extend {BOOK_HOLD_HOURS}h
                </button>
                <button disabled={busyId === o.id} onClick={() => act(o, 'cancel')} className="px-4 py-2 rounded-lg border border-red-300 text-red-700 font-bold inline-flex items-center gap-1 disabled:opacity-40">
                  <X size={16} /> Cancel — back on sale
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ── Settings & "Test an ISBN" (launch spec §1, §4 + Hamzah's condition 3) ──

interface AdminSettings {
  delivery: { fees: Record<string, number>; freeThreshold: number };
  pricing: PricingSettings;
}

interface TestRow {
  isbn: string;
  found: boolean;
  source?: string;
  title?: string | null;
  author?: string | null;
  format?: string | null;
  publishedDate?: string | null;
  pageCount?: number | null;
  language?: string | null;
  subjects?: string[];
  listPriceAed?: number | null;
  googleRatings?: number | null;
  wantToRead?: number | null;
  aiPopular?: boolean | null;
  aiPopularReason?: string | null;
  kind?: string;
  suggestedNow?: number | null;
  reasonNow?: string;
  keepInStore?: boolean;
  wouldBePopular?: boolean;
  popularReason?: string | null;
  suggestedIfPopularOn?: number | null;
  reasonIfPopularOn?: string;
}

// The 10-book sample report. Text after the ISBN is just a label; lines
// without a valid ISBN are skipped (scan your own Arabic / older books in).
const SAMPLE_ISBNS = `9781612680194  Rich Dad Poor Dad
9781408855652  Harry Potter and the Philosopher's Stone
9780141346809  Percy Jackson: The Lightning Thief
9780091906818  How to Win Friends and Influence People
9781509804757  The Gruffalo (children's picture book)
9780141345659  The Fault in Our Stars (Young Adult)
9780321558237  Campbell Biology 9th ed. (old textbook)
ARABIC — replace with the ISBN of an Arabic book from the shop
9781250178633  The Women, Kristin Hannah (recent hardcover)
9780552149518  The Da Vinci Code (older paperback)`;

function SettingsPanel({ onAuthError, onSaved }: { onAuthError: () => void; onSaved: (p: PricingSettings) => void }) {
  const [s, setS] = useState<AdminSettings | null>(null);
  const [stats, setStats] = useState<{ uploadsWithData: number; flagged: number; wouldFlagAtCurrentThresholds: number } | null>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const [isbnText, setIsbnText] = useState(SAMPLE_ISBNS);
  const [cond, setCond] = useState('Good');
  const [testing, setTesting] = useState(false);
  const [rows, setRows] = useState<TestRow[] | null>(null);

  const handle = (e: unknown) => {
    if ((e as Error).message === 'UNAUTHORIZED') onAuthError();
    else setErr((e as Error).message);
  };

  useEffect(() => {
    api<{ settings: AdminSettings; stats: typeof stats }>('/api/admin/books/settings')
      .then((d) => {
        setS(d.settings);
        setStats(d.stats);
      })
      .catch(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const save = async () => {
    if (!s) return;
    setSaving(true);
    setErr('');
    setMsg('');
    try {
      const d = await api<{ settings: AdminSettings }>('/api/admin/books/settings', {
        method: 'POST',
        body: {
          delivery: { fees: s.delivery.fees, free_threshold: s.delivery.freeThreshold },
          pricing: { max_without_approval: s.pricing.maxWithoutApproval },
          popular: {
            enabled: s.pricing.popular.enabled,
            min_google_ratings: s.pricing.popular.minGoogleRatings,
            min_want_to_read: s.pricing.popular.minWantToRead,
          },
        },
      });
      setS(d.settings);
      onSaved(d.settings.pricing);
      setMsg('✓ Saved. New prices and fees apply to new uploads and new orders.');
    } catch (e) {
      handle(e);
    }
    setSaving(false);
  };

  const runTest = async () => {
    const isbns = isbnText
      .split('\n')
      .map((l) => l.trim().split(/\s+/)[0] ?? '')
      .filter((x) => /^[0-9Xx-]{10,17}$/.test(x));
    if (!isbns.length) return setErr('Enter at least one ISBN (one per line).');
    setTesting(true);
    setErr('');
    try {
      const d = await api<{ results: TestRow[] }>('/api/admin/books/test-isbn', { method: 'POST', body: { isbns, condition: cond } });
      setRows(d.results);
    } catch (e) {
      handle(e);
    }
    setTesting(false);
  };

  const report = rows
    ? [
        `Faisal Books — ISBN test report (${new Date().toLocaleString()}) — condition: ${cond}`,
        `Popularity thresholds now: ${s?.pricing.popular.minGoogleRatings} Google ratings / ${s?.pricing.popular.minWantToRead} OL want-to-read; popularity ${s?.pricing.popular.enabled ? 'ON' : 'OFF'}`,
        '',
        ...rows.map((r) =>
          r.found
            ? `${r.isbn} | ${r.title}${r.author ? ` — ${r.author}` : ''} | ${r.format ?? 'format ?'} | ${r.publishedDate ?? 'date ?'} | lang ${r.language ?? '?'} | type ${r.kind} | source ${r.source ?? '?'}\n` +
              `   OL want-to-read: ${r.wantToRead ?? '—'} | AI widely known: ${r.aiPopular === true ? `YES (${r.aiPopularReason ?? ''})` : r.aiPopular === false ? 'no' : '—'} | list price AED: ${r.listPriceAed ?? '—'}\n` +
              `   Suggested now: ${r.keepInStore ? 'KEEP IN STORE' : `AED ${r.suggestedNow}`} (${r.reasonNow})\n` +
              `   Popular at these thresholds: ${r.wouldBePopular ? `YES (${r.popularReason})` : 'no'} → price if popularity ON: ${r.suggestedIfPopularOn ?? 'keep in store'}`
            : `${r.isbn} | NOT FOUND in Google Books or Open Library`
        ),
      ].join('\n')
    : '';

  if (!s) return <Loader2 className="animate-spin mx-auto text-gray-400" />;
  const setFee = (em: string, v: string) =>
    setS({ ...s, delivery: { ...s.delivery, fees: { ...s.delivery.fees, [em]: Number(v.replace(/[^0-9]/g, '')) || 0 } } });
  const field = 'mt-1 w-full px-3 py-2 rounded-lg border border-gray-300 text-base font-normal text-black';

  return (
    <div className="space-y-4">
      {err && <div className="rounded-lg bg-red-50 border border-red-200 text-red-700 px-4 py-3">{err}</div>}
      {msg && <div className="rounded-lg bg-green-50 border border-green-200 text-green-800 px-4 py-3">{msg}</div>}

      <section className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
        <h2 className="font-heading">DELIVERY FEES (AED)</h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {UAE_EMIRATES.map((em) => (
            <label key={em} className="text-xs font-bold text-gray-500">
              {em}
              <input value={String(s.delivery.fees[em] ?? '')} onChange={(e) => setFee(em, e.target.value)} inputMode="numeric" className={field} />
            </label>
          ))}
        </div>
        <label className="text-xs font-bold text-gray-500 block max-w-xs">
          FREE DELIVERY FROM (books subtotal, AED)
          <input
            value={String(s.delivery.freeThreshold)}
            onChange={(e) => setS({ ...s, delivery: { ...s.delivery, freeThreshold: Number(e.target.value.replace(/[^0-9]/g, '')) || 0 } })}
            inputMode="numeric"
            className={field}
          />
        </label>
        <p className="text-xs text-gray-500">Pickup at the Ajman shop is always free.</p>
      </section>

      <section className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
        <h2 className="font-heading">PRICING</h2>
        <label className="text-xs font-bold text-gray-500 block max-w-xs">
          MAX PRICE WITHOUT ADMIN APPROVAL (AED)
          <input
            value={String(s.pricing.maxWithoutApproval)}
            onChange={(e) => setS({ ...s, pricing: { ...s.pricing, maxWithoutApproval: Number(e.target.value.replace(/[^0-9]/g, '')) || 0 } })}
            inputMode="numeric"
            className={field}
          />
        </label>
      </section>

      <section className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
        <h2 className="font-heading">POPULAR BOOK FLAG</h2>
        <label className="flex items-center gap-2 font-bold">
          <input
            type="checkbox"
            checked={s.pricing.popular.enabled}
            onChange={(e) => setS({ ...s, pricing: { ...s.pricing, popular: { ...s.pricing.popular, enabled: e.target.checked } } })}
            className="w-5 h-5"
          />
          Popular flag ON (upload banner, +1 price tier, &quot;Popular pick&quot; badge)
        </label>
        <div className="grid grid-cols-2 gap-3 max-w-md">
          <label className="text-xs font-bold text-gray-500">
            MIN GOOGLE RATINGS
            <input
              value={String(s.pricing.popular.minGoogleRatings)}
              onChange={(e) => setS({ ...s, pricing: { ...s.pricing, popular: { ...s.pricing.popular, minGoogleRatings: Number(e.target.value.replace(/[^0-9]/g, '')) || 0 } } })}
              inputMode="numeric"
              className={field}
            />
          </label>
          <label className="text-xs font-bold text-gray-500">
            MIN OPEN LIBRARY WANT-TO-READ
            <input
              value={String(s.pricing.popular.minWantToRead)}
              onChange={(e) => setS({ ...s, pricing: { ...s.pricing, popular: { ...s.pricing.popular, minWantToRead: Number(e.target.value.replace(/[^0-9]/g, '')) || 0 } } })}
              inputMode="numeric"
              className={field}
            />
          </label>
        </div>
        {stats && (
          <p className="text-sm text-gray-600">
            Last {stats.uploadsWithData} uploads with lookup data: <b>{stats.flagged}</b> flagged Popular · <b>{stats.wouldFlagAtCurrentThresholds}</b> would be at the saved thresholds.
          </p>
        )}
      </section>

      <button onClick={save} disabled={saving} className="w-full py-3 rounded-lg bg-black text-yellow font-heading disabled:opacity-40">
        {saving ? 'SAVING…' : 'SAVE SETTINGS'}
      </button>

      <RecheckSection onError={setErr} onAuthError={onAuthError} />

      <ExportSection onError={setErr} onAuthError={onAuthError} />

      <section className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
        <h2 className="font-heading">TEST AN ISBN</h2>
        <p className="text-xs text-gray-500">Runs the real lookup + price rules. Saves nothing. One ISBN per line; text after the ISBN is ignored.</p>
        <textarea value={isbnText} onChange={(e) => setIsbnText(e.target.value)} rows={10} className="w-full px-3 py-2 rounded-lg border border-gray-300 font-mono text-sm" />
        <div className="flex flex-wrap gap-2 items-center">
          <select value={cond} onChange={(e) => setCond(e.target.value)} className="px-3 py-2 rounded-lg border border-gray-300 bg-white text-base">
            {BOOK_GRADES.map((g) => (
              <option key={g} value={g}>Price as: {bookGradeLabel(g)}</option>
            ))}
          </select>
          <button onClick={runTest} disabled={testing} className="px-4 py-2 rounded-lg bg-black text-yellow font-bold disabled:opacity-40">
            {testing ? 'Looking up…' : 'Run test'}
          </button>
          {rows && (
            <button onClick={() => navigator.clipboard?.writeText(report)} className="px-4 py-2 rounded-lg border border-gray-300 font-bold">
              Copy report
            </button>
          )}
        </div>
        {rows && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-gray-500 border-b">
                  <th className="py-2 pr-2">Book</th>
                  <th className="pr-2">AI widely known</th>
                  <th className="pr-2">OL want-to-read</th>
                  <th className="pr-2">Suggested now</th>
                  <th className="pr-2">Popular?</th>
                  <th>If popularity ON</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.isbn} className="border-b align-top">
                    <td className="py-2 pr-2">
                      {r.found ? (
                        <>
                          <b>{r.title}</b>
                          <br />
                          <span className="text-gray-500">
                            {r.isbn} · {r.format ?? 'format ?'} · {r.publishedDate ?? 'date ?'} · {r.language ?? '?'} · {r.kind}
                          </span>
                        </>
                      ) : (
                        <span className="text-red-700">{r.isbn} — not found</span>
                      )}
                    </td>
                    <td className="pr-2">{r.aiPopular === true ? `Yes — ${r.aiPopularReason ?? ''}` : r.aiPopular === false ? 'No' : '—'}</td>
                    <td className="pr-2">{r.wantToRead ?? '—'}</td>
                    <td className="pr-2">{r.found ? (r.keepInStore ? <b className="text-red-700">Keep in store</b> : <b>AED {r.suggestedNow}</b>) : ''}<br /><span className="text-gray-500">{r.reasonNow}</span></td>
                    <td className="pr-2">{r.wouldBePopular ? `⭐ ${r.popularReason}` : r.found ? 'no' : ''}</td>
                    <td>{r.found ? (r.suggestedIfPopularOn ? `AED ${r.suggestedIfPopularOn}` : 'Keep in store') : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

// ── Download data (CSV, opens in Excel / Google Sheets) ──

const EXPORTS: Array<{ type: string; label: string; hint: string }> = [
  { type: 'books', label: 'All books', hint: 'Every book, every status (live, sold, pending, removed) with all details' },
  { type: 'orders', label: 'All orders', hint: 'One row per order — customer, delivery, fee, total, status' },
  { type: 'order_items', label: 'Books in orders', hint: 'One row per book ordered — what sells, where, at what price' },
  { type: 'activity', label: 'Activity log', hint: 'Uploads, approvals, sales — who did what, when' },
];

function ExportSection({ onError, onAuthError }: { onError: (m: string) => void; onAuthError: () => void }) {
  const [busy, setBusy] = useState('');
  const download = async (type: string) => {
    setBusy(type);
    try {
      // Fetch with the admin token (a plain link can't send it), then save.
      const token = getToken();
      const res = await fetch(`/api/admin/books/export?type=${type}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        cache: 'no-store',
      });
      if (res.status === 401) {
        sessionStorage.removeItem(SESSION_KEY);
        onAuthError();
        return;
      }
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Download failed (${res.status})`);
      const blob = await res.blob();
      const name = res.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] ?? `faisal-books-${type}.csv`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) {
      onError((e as Error).message);
    }
    setBusy('');
  };
  return (
    <section className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
      <h2 className="font-heading">DOWNLOAD DATA (EXCEL / CSV)</h2>
      <div className="grid sm:grid-cols-2 gap-2">
        {EXPORTS.map((x) => (
          <button
            key={x.type}
            onClick={() => download(x.type)}
            disabled={!!busy}
            className="text-left rounded-lg border-2 border-gray-200 hover:border-black p-3 disabled:opacity-40"
          >
            <span className="font-bold block">{busy === x.type ? 'Preparing…' : `⬇ ${x.label}`}</span>
            <span className="text-xs text-gray-500">{x.hint}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

// ── Re-check books (2026-12-13) ──
// Re-runs lookup + cover title fix + AI popularity on every pending / live /
// reserved book, in batches. Never changes a price; lists books whose
// suggested price is now higher so a person can decide.

type HigherRow = { id: string; title: string | null; status: string; price: number; suggested: number; reason: string };

function RecheckSection({ onError, onAuthError }: { onError: (m: string) => void; onAuthError: () => void }) {
  const [running, setRunning] = useState(false);
  const [checked, setChecked] = useState(0);
  const [higher, setHigher] = useState<HigherRow[] | null>(null);
  const run = async () => {
    if (!window.confirm('Re-check all pending, live and reserved books? Prices will NOT change.')) return;
    setRunning(true);
    setChecked(0);
    setHigher(null);
    const found: HigherRow[] = [];
    let after: string | null = null;
    try {
      for (let i = 0; i < 1000; i++) {
        const r: { checked: number; higher: HigherRow[]; next: string | null } = await api('/api/admin/books', {
          method: 'POST',
          body: { action: 'recheck', after },
        });
        found.push(...r.higher);
        setChecked((c) => c + r.checked);
        if (!r.next) break;
        after = r.next;
      }
      setHigher(found);
    } catch (e) {
      if ((e as Error).message === 'UNAUTHORIZED') onAuthError();
      else onError((e as Error).message);
    }
    setRunning(false);
  };
  return (
    <section className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
      <h2 className="font-heading">RE-CHECK BOOKS</h2>
      <p className="text-xs text-gray-500">
        Updates book data, fixes missing titles from the cover photo, and re-checks Popular for every pending, live and reserved book.
        Prices are never changed.
      </p>
      <button onClick={run} disabled={running} className="px-4 py-2 rounded-lg bg-black text-yellow font-bold disabled:opacity-40">
        {running ? `Checking… ${checked} done` : 'Re-check books'}
      </button>
      {higher && (
        <div className="text-sm">
          <p className="font-bold">
            ✓ {checked} books checked. {higher.length ? `${higher.length} now suggest a higher price:` : 'No book suggests a higher price.'}
          </p>
          {higher.length > 0 && (
            <ul className="mt-2 divide-y border rounded-lg">
              {higher.map((h) => (
                <li key={h.id} className="p-2">
                  <b>{h.title ?? 'Untitled'}</b> <span className="text-gray-500">({h.status})</span>
                  <br />
                  Now AED {h.price} → suggested <b>AED {h.suggested}</b>
                  <span className="text-gray-500"> · {h.reason}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
