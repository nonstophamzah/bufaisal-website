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
import { AlertTriangle, Check, ExternalLink, Loader2, RefreshCw, X } from 'lucide-react';
import { BOOK_CATEGORY_NAMES, BOOK_GRADES, bookPhotoUrl, type BookItem } from '@/lib/books';

const SESSION_KEY = 'admin_session';
type Tab = 'pending' | 'published' | 'sold' | 'archived' | 'processing';
const TABS: { id: Tab; label: string }[] = [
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
  const [tab, setTab] = useState<Tab>('pending');
  const [items, setItems] = useState<BookItem[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(false);
  const [q, setQ] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (getToken()) setAuthed(true);
  }, []);

  const load = useCallback(async () => {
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
        <div className="flex gap-2">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search title, author or ISBN"
            className="flex-1 px-3 py-2 rounded-lg border border-gray-300"
          />
          <button onClick={load} className="px-3 rounded-lg border border-gray-300 bg-white" aria-label="Refresh">
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>

        {error && <div className="rounded-lg bg-red-50 border border-red-200 text-red-700 px-4 py-3">{error}</div>}
        {loading && items.length === 0 && <Loader2 className="animate-spin mx-auto text-gray-400" />}
        {!loading && items.length === 0 && <p className="text-center text-gray-500 py-12">Nothing here.</p>}

        {items.map((item) =>
          tab === 'pending' ? (
            <PendingCard key={item.id} item={item} onAct={act} />
          ) : (
            <RowCard key={item.id} item={item} tab={tab} onAct={act} />
          )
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

function PendingCard({
  item,
  onAct,
}: {
  item: BookItem;
  onAct: (id: string, action: string, edits?: Record<string, unknown>) => Promise<void>;
}) {
  const [title, setTitle] = useState(item.admin_title ?? item.ai_title ?? item.lookup_title ?? '');
  const [author, setAuthor] = useState(item.admin_author ?? item.ai_author ?? item.lookup_authors?.join(', ') ?? '');
  const [category, setCategory] = useState(item.admin_category ?? item.ai_category ?? 'Other');
  const [summary, setSummary] = useState(item.admin_summary ?? item.ai_summary ?? '');
  const [price, setPrice] = useState(String(item.admin_price_aed ?? item.worker_price_aed));
  const [grade, setGrade] = useState(item.admin_condition_grade ?? item.worker_condition_grade);
  const [busy, setBusy] = useState(false);

  const edits = () => {
    const e: Record<string, unknown> = {};
    const aiTitle = item.ai_title ?? item.lookup_title ?? '';
    const aiAuthor = item.ai_author ?? item.lookup_authors?.join(', ') ?? '';
    if (title !== aiTitle) e.title = title;
    if (author !== aiAuthor) e.author = author;
    if (category !== (item.ai_category ?? 'Other')) e.category = category;
    if (summary !== (item.ai_summary ?? '')) e.summary = summary;
    if (Number(price) !== item.worker_price_aed) e.price_aed = Number(price);
    if (grade !== item.worker_condition_grade) e.condition_grade = grade;
    return e;
  };

  const run = async (action: string) => {
    setBusy(true);
    await onAct(item.id, action, action === 'approve' || action === 'save' ? edits() : undefined);
    setBusy(false);
  };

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
          <p>
            ISBN: <b>{item.lookup_isbn_13 ?? item.worker_isbn ?? '—'}</b> · Lookup: {item.lookup_source ?? '—'}
          </p>
          {item.lookup_publisher && <p>Publisher: {item.lookup_publisher} ({item.lookup_published_date ?? '?'})</p>}
          {item.lookup_page_count && <p>{item.lookup_page_count} pages</p>}
          {typeof conf === 'number' && <p>AI confidence: <b>{Math.round(conf * 100)}%</b></p>}
          {item.worker_note && <p>Note: “{item.worker_note}”</p>}
          {flags.length > 0 && (
            <p className="text-orange-700 inline-flex items-center gap-1">
              <AlertTriangle size={14} /> {flags.join(', ')}
            </p>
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
        <label className="text-xs font-bold text-gray-500">
          CATEGORY
          <select value={category} onChange={(e) => setCategory(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border border-gray-300 text-sm text-black font-normal">
            {BOOK_CATEGORY_NAMES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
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
  onAct: (id: string, action: string) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const run = async (action: string) => {
    if (action === 'unpublish' && !window.confirm('Remove this book from the website?')) return;
    setBusy(true);
    await onAct(item.id, action);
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
