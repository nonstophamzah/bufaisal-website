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
import { BOOK_CATEGORY_NAMES, BOOK_GRADES, BOOK_HOLD_HOURS, MAX_BOOK_CATEGORIES, bookPhotoUrl, type BookItem } from '@/lib/books';

const SESSION_KEY = 'admin_session';
type Tab = 'orders' | 'pending' | 'published' | 'sold' | 'archived' | 'processing';
const TABS: { id: Tab; label: string }[] = [
  { id: 'orders', label: 'Orders' },
  { id: 'pending', label: 'Pending' },
  { id: 'published', label: 'Live' },
  { id: 'sold', label: 'Sold' },
  { id: 'archived', label: 'Rejected / Removed' },
  { id: 'processing', label: 'Processing' },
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

  useEffect(() => {
    if (getToken()) setAuthed(true);
  }, []);

  useEffect(() => setNotice(''), [tab]);

  const load = useCallback(async () => {
    if (tab === 'orders') return;
    setLoading(true);
    setError('');
    try {
      const data = await api<{ items: BookItem[]; counts: Record<string, number> }>(
        `/api/admin/books?status=${tab}${q ? `&q=${encodeURIComponent(q)}` : ''}`
      );
      setItems(data.items);
      setCounts(data.counts);
    } catch (e) {
      if ((e as Error).message === 'UNAUTHORIZED') setAuthed(false);
      else setError((e as Error).message);
    }
    setLoading(false);
  }, [tab, q]);

  useEffect(() => {
    if (authed) load();
  }, [authed, load]);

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
        <div className={`flex gap-2 ${tab === 'orders' ? 'hidden' : ''}`}>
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
        {tab === 'orders' ? (
          <OrdersPanel onAuthError={() => setAuthed(false)} />
        ) : (
          <>
        {tab === 'pending' && items.some((i) => !(i.ai_flags ?? []).length) && (
          <ApproveAllBar
            items={items}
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
            <PendingCard key={item.id} item={item} onAct={act} />
          ) : (
            <RowCard key={item.id} item={item} tab={tab} onAct={act} />
          )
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
};

function PendingCard({
  item,
  onAct,
}: {
  item: BookItem;
  onAct: (id: string, action: string, edits?: Record<string, unknown>) => Promise<void>;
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
                <option key={g}>{g}</option>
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
  onDone,
  onError,
}: {
  items: BookItem[];
  onDone: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const clean = items.filter((i) => !(i.ai_flags ?? []).length).length;
  const flagged = items.length - clean;
  const run = async () => {
    if (!window.confirm(`Approve ${clean} book${clean === 1 ? '' : 's'} with no warnings? Flagged books stay here for you to check.`)) return;
    setBusy(true);
    try {
      const r = await api<{ approved: number; skipped: number }>('/api/admin/books', {
        method: 'POST',
        body: { action: 'approve_all' },
      });
      onDone(`✓ ${r.approved} approved and live.${r.skipped ? ` ${r.skipped} need a manual check.` : ''}`);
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
