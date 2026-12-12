'use client';

// /books/cart — review the cart, enter order details, then:
//   1. POST /api/books/orders → saves the order + HOLDS the books for
//      BOOK_HOLD_HOURS (they disappear from the site for everyone else),
//   2. confirmation screen with the order number + a tap-to-open WhatsApp
//      button (a user tap, so mobile browsers never block the app switch).
// Delivery fees (launch spec 2026-12-12): per-emirate fee from admin
// settings, free from the threshold up, pickup free. Shown here for the
// customer; the order API recomputes the fee server-side and that value is
// what goes into the order + WhatsApp message.

/* eslint-disable @next/next/no-img-element */

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { CheckCircle2, MessageCircle, Trash2 } from 'lucide-react';
import { useLang } from '@/lib/lang';
import { useBookCart } from '@/lib/book-cart';
import { getRefCode } from '@/lib/attribution';
import { REF_SHORT, type RefCode } from '@/lib/attribution';
import {
  BOOK_HOLD_HOURS,
  UAE_EMIRATES,
  bookGradeLabel,
  bookPhotoUrl,
  buildCartWhatsAppUrl,
  normalizeUaeMobile,
  type CartBook,
  type CartOrderDetails,
} from '@/lib/books';
import { trackBookOrderSent } from '../book-tracking';
import { DEFAULT_DELIVERY_SETTINGS, deliveryFee, type DeliverySettings } from '@/lib/book-pricing';

const DETAILS_KEY = 'bufaisal_books_order_details_v1';

export default function BooksCartPage() {
  const { t } = useLang();
  const cart = useBookCart();
  const [name, setName] = useState('');
  const [method, setMethod] = useState<'delivery' | 'pickup'>('delivery');
  const [emirate, setEmirate] = useState('');
  const [area, setArea] = useState('');
  const [note, setNote] = useState('');
  const [phone, setPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [placed, setPlaced] = useState<{
    orderNo: string;
    url: string;
    items: CartBook[];
    subtotal: number;
    fee: number | null;
    total: number | null;
  } | null>(null);
  const [delivery, setDelivery] = useState<DeliverySettings>(DEFAULT_DELIVERY_SETTINGS);

  useEffect(() => {
    fetch('/api/books/settings', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.fees) setDelivery({ fees: d.fees, freeThreshold: d.freeThreshold });
      })
      .catch(() => {});
  }, []);

  const { refreshAvailability } = cart;
  useEffect(() => {
    void refreshAvailability();
    try {
      const saved = JSON.parse(window.localStorage.getItem(DETAILS_KEY) ?? '{}');
      if (saved.name) setName(saved.name);
      if (saved.phone) setPhone(saved.phone);
      if (saved.emirate) setEmirate(saved.emirate);
      if (saved.area) setArea(saved.area);
      if (saved.method === 'pickup' || saved.method === 'delivery') setMethod(saved.method);
    } catch {
      /* ignore */
    }
  }, [refreshAvailability]);

  const available = cart.items.filter((b) => !cart.unavailable.has(b.id));
  const phoneOk = !!normalizeUaeMobile(phone);
  const subtotal = available.reduce((sum, b) => sum + b.price, 0);
  const fee = deliveryFee(method, method === 'delivery' ? emirate : null, subtotal, delivery);
  const toFree = Math.max(0, delivery.freeThreshold - subtotal);
  const valid =
    available.length > 0 && name.trim().length > 1 && phoneOk && (method === 'pickup' || (emirate && area.trim()));

  const placeOrder = async () => {
    if (!valid || submitting) return;
    setSubmitting(true);
    setError('');
    const ref = getRefCode();
    const details: CartOrderDetails = {
      name: name.trim(),
      phone: normalizeUaeMobile(phone) ?? phone,
      method,
      emirate: method === 'delivery' ? emirate : undefined,
      area: method === 'delivery' ? area.trim() : undefined,
      note: note.trim() || undefined,
    };
    try {
      window.localStorage.setItem(
        DETAILS_KEY,
        JSON.stringify({ name: details.name, phone, method, emirate, area: details.area })
      );
    } catch {
      /* ignore */
    }
    try {
      const res = await fetch('/api/books/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          book_ids: available.map((b) => b.id),
          ...details,
          source: ref ? REF_SHORT[ref as RefCode] : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409) {
        await cart.refreshAvailability();
        setError(t('Some books were just reserved by another customer. They are greyed out above — remove them and try again.', 'تم حجز بعض الكتب للتو من عميل آخر. أزلها وحاول مرة أخرى.'));
      } else if (!res.ok || !data.order_no) {
        setError(data.error || t('Could not save your order. Please try again.', 'تعذر حفظ الطلب. حاول مرة أخرى.'));
      } else {
        const locs: Record<string, string> = data.locations ?? {};
        const withLoc = available.map((b) => ({ ...b, location: locs[b.id] ?? null }));
        const srvFee: number | null = typeof data.delivery_fee === 'number' ? data.delivery_fee : null;
        const srvTotal: number | null = typeof data.total === 'number' ? data.total : null;
        const url = buildCartWhatsAppUrl(
          withLoc,
          { ...details, orderNo: data.order_no, deliveryFee: srvFee, total: srvTotal },
          ref
        );
        trackBookOrderSent({
          orderNo: data.order_no,
          total: srvTotal ?? subtotal,
          items: available.map((b) => ({ id: b.id, title: b.title, isbn: b.isbn, price: b.price })),
        });
        setPlaced({ orderNo: data.order_no, url, items: available, subtotal: Number(data.subtotal ?? subtotal), fee: srvFee, total: srvTotal });
        cart.clear();
        window.scrollTo({ top: 0 });
      }
    } catch {
      setError(t('No connection. Please try again.', 'لا يوجد اتصال. حاول مرة أخرى.'));
    }
    setSubmitting(false);
  };

  // Order saved + books held → confirmation. The WhatsApp button is a real
  // tap (mobile browsers block app switches that aren't user-initiated).
  if (placed) {
    return (
      <div className="pt-5 pb-16 px-4 max-w-md mx-auto text-center space-y-4">
        <CheckCircle2 className="mx-auto text-green-600" size={48} />
        <h1 className="font-heading text-2xl">
          {t(`ORDER ${placed.orderNo} RECEIVED`, `تم استلام الطلب ${placed.orderNo}`)}
        </h1>
        <p className="text-gray-700">
          {t(
            `Your ${placed.items.length} book${placed.items.length === 1 ? ' is' : 's are'} reserved for ${BOOK_HOLD_HOURS} hours.`,
            `تم حجز كتبك (${placed.items.length}) لمدة ${BOOK_HOLD_HOURS} ساعة.`
          )}
        </p>
        <p className="font-bold">{t('Last step: send the order on WhatsApp so our team can confirm it.', 'الخطوة الأخيرة: أرسل الطلب عبر واتساب ليؤكده فريقنا.')}</p>
        <a
          href={placed.url}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-center gap-2 w-full py-4 rounded-lg bg-[#25D366] text-white font-bold text-lg"
        >
          <MessageCircle size={20} /> {t('Send order on WhatsApp', 'أرسل الطلب عبر واتساب')}
        </a>
        <div className="text-start border rounded-lg p-3 space-y-1 text-sm">
          {placed.items.map((b) => (
            <div key={b.id} className="flex justify-between gap-2">
              <span className="line-clamp-1">{b.title}</span>
              <span className="whitespace-nowrap">AED {b.price}</span>
            </div>
          ))}
          <div className="flex justify-between font-bold border-t pt-1">
            <span>{t('Books subtotal', 'مجموع الكتب')}</span>
            <span>AED {placed.subtotal}</span>
          </div>
          {placed.fee !== null && (
            <>
              <div className="flex justify-between">
                <span>{t('Delivery', 'التوصيل')}</span>
                <span>{placed.fee === 0 ? t('FREE', 'مجاني') : `AED ${placed.fee}`}</span>
              </div>
              <div className="flex justify-between font-bold">
                <span>{t('Total', 'المجموع')}</span>
                <span>AED {placed.total ?? placed.subtotal + placed.fee}</span>
              </div>
            </>
          )}
        </div>
        <Link href="/books" className="inline-block underline text-sm">{t('Keep browsing', 'متابعة التصفح')}</Link>
      </div>
    );
  }

  return (
    <div className="pt-5 pb-16">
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
                      <p className="text-gray-500 text-xs">{bookGradeLabel(b.condition)}</p>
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
                <span>AED {subtotal}</span>
              </div>
              {available.length > 0 && (
                <p className={`text-sm font-bold rounded-lg px-3 py-2 ${toFree > 0 ? 'bg-yellow/40' : 'bg-green-50 text-green-800'}`}>
                  {toFree > 0
                    ? t(`Add AED ${toFree} more for free delivery`, `أضف ${toFree} درهم للحصول على توصيل مجاني`)
                    : t('✓ Free delivery on this order', '✓ توصيل مجاني لهذا الطلب')}
                </p>
              )}
            </section>

            <section className="space-y-4">
              <h2 className="font-heading text-lg">{t('ORDER DETAILS', 'تفاصيل الطلب')}</h2>
              <label className="block text-sm font-bold">
                {t('Your name', 'الاسم')}
                <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" className="mt-1 w-full px-3 py-3 rounded-lg border border-gray-300 font-normal text-base" />
              </label>
              <label className="block text-sm font-bold">
                {t('UAE mobile number', 'رقم الجوال')}
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="05X XXX XXXX"
                  className={`mt-1 w-full px-3 py-3 rounded-lg border font-normal text-base ${phone && !phoneOk ? 'border-red-400' : 'border-gray-300'}`}
                />
                {phone && !phoneOk && (
                  <span className="text-xs text-red-600 font-normal">{t('Enter a UAE mobile like 050 123 4567', 'أدخل رقماً إماراتياً مثل 050 123 4567')}</span>
                )}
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
                    <select value={emirate} onChange={(e) => setEmirate(e.target.value)} className="mt-1 w-full px-3 py-3 rounded-lg border border-gray-300 bg-white font-normal text-base">
                      <option value="">{t('Choose…', 'اختر…')}</option>
                      {UAE_EMIRATES.map((e) => (
                        <option key={e} value={e}>
                          {e}
                          {typeof delivery.fees[e] === 'number' ? ` — ${subtotal >= delivery.freeThreshold ? t('free', 'مجاني') : `AED ${delivery.fees[e]}`}` : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-sm font-bold">
                    {t('Area / building', 'المنطقة / المبنى')}
                    <input value={area} onChange={(e) => setArea(e.target.value)} autoComplete="street-address" className="mt-1 w-full px-3 py-3 rounded-lg border border-gray-300 font-normal text-base" />
                  </label>
                </>
              )}

              <label className="block text-sm font-bold">
                {t('Note (optional)', 'ملاحظة (اختياري)')}
                <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder={t('Map pin link, best time to call…', 'رابط الموقع، أفضل وقت للاتصال…')} className="mt-1 w-full px-3 py-3 rounded-lg border border-gray-300 font-normal text-base" />
              </label>

              <p className="text-xs text-gray-500">
                {t(
                  `Your books will be reserved for ${BOOK_HOLD_HOURS} hours. Our team confirms the order and delivery on WhatsApp before you pay.`,
                  `سيتم حجز كتبك لمدة ${BOOK_HOLD_HOURS} ساعة. يؤكد فريقنا الطلب والتوصيل عبر واتساب قبل الدفع.`
                )}
              </p>

              {/* Total — appears once the fee is known (emirate chosen, or pickup) */}
              <div className="rounded-lg border border-gray-200 p-3 space-y-1 text-sm">
                <div className="flex justify-between">
                  <span>{t('Books', 'الكتب')}</span>
                  <span>AED {subtotal}</span>
                </div>
                <div className="flex justify-between">
                  <span>{method === 'pickup' ? t('Pickup in Ajman', 'استلام من عجمان') : t('Delivery', 'التوصيل')}</span>
                  <span>
                    {fee === null ? t('choose your emirate', 'اختر الإمارة') : fee === 0 ? t('FREE', 'مجاني') : `AED ${fee}`}
                  </span>
                </div>
                <div className="flex justify-between font-bold text-base border-t pt-1">
                  <span>{t('Total', 'المجموع')}</span>
                  <span>{fee === null ? '—' : `AED ${subtotal + fee}`}</span>
                </div>
              </div>

              {error && <div className="rounded-lg bg-red-50 border border-red-200 text-red-700 px-4 py-3 text-sm">{error}</div>}

              <button
                onClick={placeOrder}
                disabled={!valid || submitting}
                className="w-full inline-flex items-center justify-center gap-2 py-4 rounded-lg bg-black text-yellow font-bold text-lg disabled:opacity-40"
              >
                {submitting ? t('Reserving your books…', 'جارٍ حجز كتبك…') : t('Reserve books & continue', 'احجز الكتب وتابع')}
              </button>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
