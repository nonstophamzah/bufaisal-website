'use client';

// /books/cart — review the cart, enter order details, send ONE WhatsApp
// message. No order table, no holds, no delivery fee quoted (2026-12-11):
// staff confirm availability + delivery in the chat.

/* eslint-disable @next/next/no-img-element */

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { CheckCircle2, MessageCircle, Trash2 } from 'lucide-react';
import { useLang } from '@/lib/lang';
import { useBookCart } from '@/lib/book-cart';
import { getRefCode } from '@/lib/attribution';
import { UAE_EMIRATES, bookPhotoUrl, buildCartWhatsAppUrl, type CartOrderDetails } from '@/lib/books';
import { trackBookOrderSent } from '../book-tracking';

const DETAILS_KEY = 'bufaisal_books_order_details_v1';

export default function BooksCartPage() {
  const { t } = useLang();
  const cart = useBookCart();
  const [name, setName] = useState('');
  const [method, setMethod] = useState<'delivery' | 'pickup'>('delivery');
  const [emirate, setEmirate] = useState('');
  const [area, setArea] = useState('');
  const [note, setNote] = useState('');
  const [sentUrl, setSentUrl] = useState<string | null>(null);

  const { refreshAvailability } = cart;
  useEffect(() => {
    void refreshAvailability();
    try {
      const saved = JSON.parse(window.localStorage.getItem(DETAILS_KEY) ?? '{}');
      if (saved.name) setName(saved.name);
      if (saved.emirate) setEmirate(saved.emirate);
      if (saved.area) setArea(saved.area);
      if (saved.method === 'pickup' || saved.method === 'delivery') setMethod(saved.method);
    } catch {
      /* ignore */
    }
  }, [refreshAvailability]);

  const available = cart.items.filter((b) => !cart.unavailable.has(b.id));
  const valid = available.length > 0 && name.trim().length > 1 && (method === 'pickup' || (emirate && area.trim()));

  const send = () => {
    if (!valid) return;
    const details: CartOrderDetails = {
      name: name.trim(),
      method,
      emirate: method === 'delivery' ? emirate : undefined,
      area: method === 'delivery' ? area.trim() : undefined,
      note: note.trim() || undefined,
    };
    try {
      window.localStorage.setItem(DETAILS_KEY, JSON.stringify({ name: details.name, method, emirate, area: details.area }));
    } catch {
      /* ignore */
    }
    const url = buildCartWhatsAppUrl(available, details, getRefCode());
    trackBookOrderSent(available.length, cart.subtotal);
    setSentUrl(url);
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  // After sending: keep a way back to WhatsApp in case it didn't open.
  if (sentUrl) {
    return (
      <div className="pt-32 pb-16 px-4 max-w-md mx-auto text-center space-y-4">
        <CheckCircle2 className="mx-auto text-green-600" size={48} />
        <h1 className="font-heading text-2xl">{t('ORDER SENT TO WHATSAPP', 'تم إرسال الطلب عبر واتساب')}</h1>
        <p className="text-gray-600">
          {t(
            'Press send in WhatsApp if you haven’t yet. Our team will confirm your books and delivery there.',
            'اضغط إرسال في واتساب إن لم تفعل. سيؤكد فريقنا الكتب والتوصيل هناك.'
          )}
        </p>
        <a href={sentUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 px-5 py-3 rounded-lg bg-[#25D366] text-white font-bold">
          <MessageCircle size={18} /> {t('Open WhatsApp again', 'افتح واتساب مرة أخرى')}
        </a>
        <div className="flex flex-col gap-2 pt-4">
          <button
            onClick={() => {
              cart.clear();
              setSentUrl(null);
            }}
            className="underline text-sm"
          >
            {t('I sent it — clear my cart', 'أرسلته — امسح السلة')}
          </button>
          <Link href="/books" className="underline text-sm">{t('Keep browsing', 'متابعة التصفح')}</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="pt-32 pb-16">
      <div className="max-w-2xl mx-auto px-4 space-y-6">
        <h1 className="font-heading text-2xl">{t('YOUR ORDER', 'طلبك')}</h1>

        {cart.items.length === 0 ? (
          <div className="text-center py-12 space-y-4">
            <p className="text-gray-600">{t('Your cart is empty.', 'السلة فارغة.')}</p>
            <Link href="/books" className="inline-block px-5 py-3 rounded-lg bg-black text-yellow font-bold">
              {t('Browse books', 'تصفح الكتب')}
            </Link>
          </div>
        ) : (
          <>
            <section className="space-y-3">
              {cart.items.map((b) => {
                const gone = cart.unavailable.has(b.id);
                return (
                  <div key={b.id} className={`flex gap-3 items-center ${gone ? 'opacity-50' : ''}`}>
                    <img src={bookPhotoUrl(b.photo, 256) ?? ''} alt="" className="w-12 h-[72px] object-cover rounded bg-gray-100" />
                    <div className="flex-1 min-w-0 text-sm">
                      <Link href={`/books/${b.slug}`} className="font-bold line-clamp-2">{b.title}</Link>
                      <p className="text-gray-500 text-xs">{b.condition}</p>
                    </div>
                    {gone ? (
                      <span className="text-red-600 text-xs font-bold">{t('No longer available', 'لم يعد متوفراً')}</span>
                    ) : (
                      <span className="font-bold text-sm whitespace-nowrap">AED {b.price}</span>
                    )}
                    <button onClick={() => cart.remove(b.id)} aria-label={t('Remove', 'إزالة')} className="p-2 text-gray-400">
                      <Trash2 size={16} />
                    </button>
                  </div>
                );
              })}
              <div className="flex justify-between font-bold border-t pt-3">
                <span>{t('Books subtotal', 'مجموع الكتب')} ({available.length})</span>
                <span>AED {cart.subtotal}</span>
              </div>
            </section>

            <section className="space-y-4">
              <h2 className="font-heading text-lg">{t('ORDER DETAILS', 'تفاصيل الطلب')}</h2>
              <label className="block text-sm font-bold">
                {t('Your name', 'الاسم')}
                <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" className="mt-1 w-full px-3 py-3 rounded-lg border border-gray-300 font-normal" />
              </label>

              <div className="grid grid-cols-2 gap-2">
                {(['delivery', 'pickup'] as const).map((m) => (
                  <button
                    key={m}
                    onClick={() => setMethod(m)}
                    className={`py-3 rounded-lg font-bold border-2 ${method === m ? 'bg-yellow border-yellow' : 'border-gray-200 text-gray-700'}`}
                  >
                    {m === 'delivery' ? t('Delivery', 'توصيل') : t('Pickup in Ajman', 'استلام من عجمان')}
                  </button>
                ))}
              </div>

              {method === 'delivery' && (
                <>
                  <label className="block text-sm font-bold">
                    {t('Emirate', 'الإمارة')}
                    <select value={emirate} onChange={(e) => setEmirate(e.target.value)} className="mt-1 w-full px-3 py-3 rounded-lg border border-gray-300 bg-white font-normal">
                      <option value="">{t('Choose…', 'اختر…')}</option>
                      {UAE_EMIRATES.map((e) => (
                        <option key={e}>{e}</option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-sm font-bold">
                    {t('Area / building', 'المنطقة / المبنى')}
                    <input value={area} onChange={(e) => setArea(e.target.value)} autoComplete="street-address" className="mt-1 w-full px-3 py-3 rounded-lg border border-gray-300 font-normal" />
                  </label>
                </>
              )}

              <label className="block text-sm font-bold">
                {t('Note (optional)', 'ملاحظة (اختياري)')}
                <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder={t('Map pin link, best time to call…', 'رابط الموقع، أفضل وقت للاتصال…')} className="mt-1 w-full px-3 py-3 rounded-lg border border-gray-300 font-normal" />
              </label>

              <p className="text-xs text-gray-500">
                {t(
                  'Our team will confirm availability and delivery on WhatsApp before you pay.',
                  'سيؤكد فريقنا التوفر والتوصيل عبر واتساب قبل الدفع.'
                )}
              </p>

              <button
                onClick={send}
                disabled={!valid}
                className="w-full inline-flex items-center justify-center gap-2 py-4 rounded-lg bg-[#25D366] text-white font-bold text-lg disabled:opacity-40"
              >
                <MessageCircle size={20} /> {t('Send order on WhatsApp', 'أرسل الطلب عبر واتساب')}
              </button>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
