'use client';

// Books cart — kept in the visitor's browser (localStorage), no accounts,
// no order table, no holds (decided 2026-12-11: holds/orders wait for real
// order volume). The cart turns into ONE WhatsApp message.
//
// Availability is re-checked against book_items whenever the cart opens:
// a book sold to someone else shows greyed out and leaves the total.

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { createClient } from '@supabase/supabase-js';
import type { CartBook, PublicBook } from '@/lib/books';

const STORAGE_KEY = 'bufaisal_books_cart_v1';
const MAX_ITEMS = 50;

interface CartContextValue {
  items: CartBook[];
  unavailable: Set<string>;
  count: number;
  subtotal: number;
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  has: (id: string) => boolean;
  add: (book: PublicBook) => void;
  remove: (id: string) => void;
  clear: () => void;
  refreshAvailability: () => Promise<void>;
}

const CartContext = createContext<CartContextValue | null>(null);

function read(): CartBook[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((b) => b && typeof b.id === 'string').slice(0, MAX_ITEMS) : [];
  } catch {
    return [];
  }
}

function write(items: CartBook[]) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    /* private mode / quota — cart still works for this page view */
  }
}

export function toCartBook(b: PublicBook): CartBook {
  return {
    id: b.id,
    slug: b.published_slug ?? '',
    title: b.published_title ?? 'Book',
    author: b.published_author,
    price: b.published_price_aed ?? 0,
    condition: b.published_condition_grade,
    photo: b.worker_photo_front_url,
    isbn: b.published_isbn_13 ?? null,
  };
}

export function BookCartProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<CartBook[]>([]);
  const [unavailable, setUnavailable] = useState<Set<string>>(new Set());
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    setItems(read());
    // Another tab changed the cart.
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) setItems(read());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const update = useCallback((fn: (prev: CartBook[]) => CartBook[]) => {
    setItems((prev) => {
      const next = fn(prev).slice(0, MAX_ITEMS);
      write(next);
      return next;
    });
  }, []);

  const refreshAvailability = useCallback(async () => {
    const ids = read().map((b) => b.id);
    if (ids.length === 0) {
      setUnavailable(new Set());
      return;
    }
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) return;
    try {
      // RLS returns published rows only, so anything missing is sold/removed.
      const { data, error } = await createClient(url, key)
        .from('book_items')
        .select('id')
        .in('id', ids)
        .eq('status', 'published');
      if (error) return;
      const live = new Set((data ?? []).map((r: { id: string }) => r.id));
      setUnavailable(new Set(ids.filter((id) => !live.has(id))));
    } catch {
      /* offline — keep the last known state */
    }
  }, []);

  useEffect(() => {
    if (drawerOpen) void refreshAvailability();
  }, [drawerOpen, refreshAvailability]);

  const value = useMemo<CartContextValue>(() => {
    const available = items.filter((b) => !unavailable.has(b.id));
    return {
      items,
      unavailable,
      count: items.length,
      subtotal: available.reduce((s, b) => s + b.price, 0),
      drawerOpen,
      setDrawerOpen,
      has: (id) => items.some((b) => b.id === id),
      add: (book) => update((prev) => (prev.some((b) => b.id === book.id) ? prev : [...prev, toCartBook(book)])),
      remove: (id) => update((prev) => prev.filter((b) => b.id !== id)),
      clear: () => update(() => []),
      refreshAvailability,
    };
  }, [items, unavailable, drawerOpen, update, refreshAvailability]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useBookCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useBookCart must be used inside BookCartProvider');
  return ctx;
}
