'use client';

// /team/books — staff upload screen for Bufaisal Books.
//
// New route; the furniture upload at /team (sacred) is NOT modified. It
// reuses the same shop login (/api/shop-auth) and session token key, so a
// worker already logged in on /team is already logged in here.
//
// Flow: back cover photo (barcode → ISBN detected on-device where the
// browser supports it) → ISBN box (type, or a Bluetooth scanner types it)
// → front cover photo → optional extra photo → condition → price → Save.
// Lookup + AI run in the background; an admin approves at /admin/books.

/* eslint-disable @next/next/no-img-element */

import { useCallback, useEffect, useRef, useState } from 'react';
import imageCompression from 'browser-image-compression';
import { BookOpen, Camera, Check, Loader2, LogOut, X } from 'lucide-react';
import { BOOK_GRADES, BOOK_PRICE_TIERS, isValidIsbn, normalizeIsbn, type BookGrade } from '@/lib/books';

const SHOP_TOKEN_KEY = 'bufaisal_shop_token';
const SHOP_LABEL_KEY = 'bufaisal_books_shop_label';
const WORKER_NAME_KEY = 'bufaisal_worker_name';
const SHOP_LABELS = ['A', 'B', 'C', 'D', 'E'] as const;

type Step = 'password' | 'name' | 'upload';
type Slot = 'back' | 'front' | 'extra';

interface BarcodeDetectorLike {
  detect(source: ImageBitmap): Promise<Array<{ rawValue: string }>>;
}

async function detectIsbnOnDevice(file: File): Promise<string | null> {
  const Ctor = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => BarcodeDetectorLike })
    .BarcodeDetector;
  if (!Ctor) return null; // iPhone Safari: the AI reads it from the photo instead
  try {
    const detector = new Ctor({ formats: ['ean_13'] });
    const bitmap = await createImageBitmap(file);
    const codes = await detector.detect(bitmap);
    for (const c of codes) {
      const isbn = normalizeIsbn(c.rawValue);
      if (isValidIsbn(isbn)) return isbn;
    }
  } catch {
    /* unsupported format / camera quirk — fall through */
  }
  return null;
}

export default function TeamBooksPage() {
  const [step, setStep] = useState<Step>('password');
  const [shopLabel, setShopLabel] = useState<string>('A');
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState(false);
  const [passwordLoading, setPasswordLoading] = useState(false);
  const [nameInput, setNameInput] = useState('');
  const [workerName, setWorkerName] = useState('');

  const [photos, setPhotos] = useState<Record<Slot, string>>({ back: '', front: '', extra: '' });
  const [uploadingSlot, setUploadingSlot] = useState<Slot | null>(null);
  const [isbn, setIsbn] = useState('');
  const [isbnSource, setIsbnSource] = useState<'' | 'scanned' | 'typed'>('');
  const [grade, setGrade] = useState<BookGrade | ''>('');
  const [price, setPrice] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [todayCount, setTodayCount] = useState<number | null>(null);
  const isbnRef = useRef<HTMLInputElement>(null);

  // Restore session.
  useEffect(() => {
    const token = sessionStorage.getItem(SHOP_TOKEN_KEY);
    const savedShop = sessionStorage.getItem(SHOP_LABEL_KEY);
    const savedName = localStorage.getItem(WORKER_NAME_KEY);
    if (savedShop) setShopLabel(savedShop);
    if (savedName) setNameInput(savedName);
    if (token && savedShop) {
      if (savedName) {
        setWorkerName(savedName);
        setStep('upload');
      } else {
        setStep('name');
      }
    }
  }, []);

  const fetchToday = useCallback(async () => {
    const token = sessionStorage.getItem(SHOP_TOKEN_KEY);
    if (!token || !workerName) return;
    try {
      const res = await fetch(`/api/team/books?worker=${encodeURIComponent(workerName)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) return logout();
      const data = await res.json();
      if (typeof data.today === 'number') setTodayCount(data.today);
    } catch {
      /* counter is cosmetic */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workerName]);

  useEffect(() => {
    if (step === 'upload') fetchToday();
  }, [step, fetchToday]);

  const logout = () => {
    sessionStorage.removeItem(SHOP_TOKEN_KEY);
    sessionStorage.removeItem(SHOP_LABEL_KEY);
    setStep('password');
  };

  const handlePassword = async () => {
    setPasswordLoading(true);
    setPasswordError(false);
    try {
      const res = await fetch('/api/shop-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shop_label: shopLabel, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.token) {
        sessionStorage.setItem(SHOP_TOKEN_KEY, data.token);
        sessionStorage.setItem(SHOP_LABEL_KEY, shopLabel);
        setPassword('');
        setStep('name');
      } else {
        setPasswordError(true);
      }
    } catch {
      setPasswordError(true);
    }
    setPasswordLoading(false);
  };

  const handleName = () => {
    const n = nameInput.trim();
    if (!n) return;
    localStorage.setItem(WORKER_NAME_KEY, n);
    setWorkerName(n);
    setStep('upload');
  };

  // Photos are PERMANENT once uploaded (same rule as furniture — never
  // auto-delete from Cloudinary).
  const handlePhoto = async (e: React.ChangeEvent<HTMLInputElement>, slot: Slot) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingSlot(slot);
    setError('');
    setSuccess(false);

    if (slot === 'back' && !isbn) {
      const found = await detectIsbnOnDevice(file);
      if (found) {
        setIsbn(found);
        setIsbnSource('scanned');
      }
    }

    let payload: Blob = file;
    try {
      payload = await imageCompression(file, {
        maxSizeMB: 0.4,
        maxWidthOrHeight: 1600,
        useWebWorker: true,
        fileType: 'image/jpeg',
        libURL: '/browser-image-compression.js',
      });
    } catch {
      payload = file;
    }

    const form = new FormData();
    form.append('file', payload);
    form.append('upload_preset', 'bufaisal_unsigned');
    try {
      const res = await fetch(
        `https://api.cloudinary.com/v1_1/${process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME}/image/upload`,
        { method: 'POST', body: form }
      );
      const data = await res.json();
      if (data.secure_url) setPhotos((p) => ({ ...p, [slot]: data.secure_url }));
      else setError('Photo upload failed. Try again.');
    } catch {
      setError('Photo upload failed. Check internet and try again.');
    }
    setUploadingSlot(null);
  };

  const priceNum = Number(price);
  const priceValid = price.trim() !== '' && Number.isInteger(priceNum) && priceNum >= 1;
  const isbnNorm = normalizeIsbn(isbn);
  const isbnInvalid = isbnNorm.length > 0 && !isValidIsbn(isbnNorm);
  const canSubmit =
    !!photos.back && !!photos.front && !!grade && priceValid && !isbnInvalid && !uploadingSlot && !submitting;

  const resetForm = () => {
    setPhotos({ back: '', front: '', extra: '' });
    setIsbn('');
    setIsbnSource('');
    setGrade('');
    setPrice('');
    setNote('');
  };

  const handleSubmit = async () => {
    if (!canSubmit) return;
    const token = sessionStorage.getItem(SHOP_TOKEN_KEY);
    if (!token) return logout();
    setSubmitting(true);
    setError('');
    const shopIndex = SHOP_LABELS.indexOf(shopLabel as (typeof SHOP_LABELS)[number]);
    try {
      const res = await fetch('/api/team/books', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          action: 'insert_book',
          book: {
            worker_id: workerName,
            worker_shop_id: `BF${shopIndex >= 0 ? shopIndex + 1 : 1}`,
            worker_isbn: isbnNorm || null,
            worker_condition_grade: grade,
            worker_price_aed: priceNum,
            worker_note: note,
            worker_photo_front_url: photos.front,
            worker_photo_back_url: photos.back,
            worker_photo_3_url: photos.extra || null,
          },
        }),
      });
      if (res.status === 401) return logout();
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Save failed. Try again.');
      } else {
        setSuccess(true);
        resetForm();
        setTodayCount((c) => (c ?? 0) + 1);
        window.scrollTo({ top: 0 });
      }
    } catch {
      setError('Save failed. Check internet and try again.');
    }
    setSubmitting(false);
  };

  // ---------------------------------------------------------------- UI

  if (step === 'password') {
    return (
      <div className="min-h-screen bg-black text-white flex items-center justify-center p-6">
        <div className="w-full max-w-sm space-y-6">
          <div className="text-center">
            <BookOpen className="mx-auto text-yellow" size={40} />
            <h1 className="font-heading text-2xl mt-3">BOOKS UPLOAD</h1>
            <p className="text-gray-400 text-sm mt-1">Same shop login as the team upload</p>
          </div>
          <div className="grid grid-cols-5 gap-2">
            {SHOP_LABELS.map((l) => (
              <button
                key={l}
                onClick={() => setShopLabel(l)}
                className={`py-3 rounded-lg font-bold text-lg ${shopLabel === l ? 'bg-yellow text-black' : 'bg-gray-800'}`}
              >
                {l}
              </button>
            ))}
          </div>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handlePassword()}
            placeholder={`Shop ${shopLabel} password`}
            className="w-full px-4 py-4 rounded-lg bg-gray-900 border border-gray-700 text-lg"
          />
          {passwordError && <p className="text-red-400 text-sm">Wrong password. Try again.</p>}
          <button
            onClick={handlePassword}
            disabled={!password || passwordLoading}
            className="w-full py-4 rounded-lg bg-yellow text-black font-bold text-lg disabled:opacity-40"
          >
            {passwordLoading ? 'Checking…' : 'Continue'}
          </button>
        </div>
      </div>
    );
  }

  if (step === 'name') {
    return (
      <div className="min-h-screen bg-black text-white flex items-center justify-center p-6">
        <div className="w-full max-w-sm space-y-6">
          <h1 className="font-heading text-2xl text-center">YOUR NAME</h1>
          <input
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleName()}
            placeholder="Name"
            className="w-full px-4 py-4 rounded-lg bg-gray-900 border border-gray-700 text-lg"
          />
          <button
            onClick={handleName}
            disabled={!nameInput.trim()}
            className="w-full py-4 rounded-lg bg-yellow text-black font-bold text-lg disabled:opacity-40"
          >
            Start uploading books
          </button>
        </div>
      </div>
    );
  }

  const PhotoSlot = ({ slot, label, hint, required }: { slot: Slot; label: string; hint: string; required?: boolean }) => (
    <div>
      <p className="text-xs font-bold uppercase tracking-wide text-gray-500 mb-1">
        {label} {required ? <span className="text-red-500">*</span> : <span className="text-gray-400">(optional)</span>}
      </p>
      {photos[slot] ? (
        <div className="relative aspect-[3/4] rounded-xl overflow-hidden bg-gray-100">
          <img src={photos[slot]} alt={label} className="w-full h-full object-cover" />
          <button
            onClick={() => setPhotos((p) => ({ ...p, [slot]: '' }))}
            className="absolute top-2 right-2 bg-black/70 text-white rounded-full p-1.5"
            aria-label={`Remove ${label}`}
          >
            <X size={16} />
          </button>
        </div>
      ) : (
        <label className="flex flex-col items-center justify-center aspect-[3/4] rounded-xl border-2 border-dashed border-gray-300 bg-gray-50 cursor-pointer text-center p-2">
          {uploadingSlot === slot ? (
            <Loader2 className="animate-spin text-gray-500" />
          ) : (
            <>
              <Camera className="text-gray-500" />
              <span className="text-xs text-gray-500 mt-2">{hint}</span>
            </>
          )}
          <input
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            disabled={!!uploadingSlot}
            onChange={(e) => handlePhoto(e, slot)}
          />
        </label>
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-white pb-32">
      <header className="sticky top-0 z-10 bg-black text-white px-4 py-3 flex items-center justify-between">
        <div>
          <p className="font-heading text-lg leading-none">ADD BOOK</p>
          <p className="text-xs text-gray-400 mt-1">
            {workerName} · Shop {shopLabel}
            {todayCount !== null && <> · Books uploaded today: <b className="text-yellow">{todayCount}</b></>}
          </p>
        </div>
        <button onClick={logout} className="p-2" aria-label="Log out">
          <LogOut size={18} />
        </button>
      </header>

      <main className="max-w-lg mx-auto p-4 space-y-6">
        {success && (
          <div className="flex items-center gap-2 rounded-lg bg-green-50 border border-green-200 text-green-800 px-4 py-3">
            <Check size={18} /> Book saved ✓ — ready for the next one.
          </div>
        )}
        {error && <div className="rounded-lg bg-red-50 border border-red-200 text-red-700 px-4 py-3">{error}</div>}

        {/* 1. Photos */}
        <div className="grid grid-cols-3 gap-3">
          <PhotoSlot slot="back" label="Back" hint="Back cover — barcode visible" required />
          <PhotoSlot slot="front" label="Front" hint="Front cover" required />
          <PhotoSlot slot="extra" label="Extra" hint="Spine / damage / inside" />
        </div>

        {/* 2. ISBN */}
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-gray-500 mb-1">ISBN (barcode number)</p>
          <input
            ref={isbnRef}
            value={isbn}
            onChange={(e) => {
              setIsbn(e.target.value);
              setIsbnSource('typed');
            }}
            inputMode="numeric"
            placeholder="978… — or leave empty, AI reads it from the photo"
            className={`w-full px-4 py-3 rounded-lg border text-lg tracking-wider ${isbnInvalid ? 'border-red-400' : 'border-gray-300'}`}
          />
          {isbnSource === 'scanned' && <p className="text-xs text-green-700 mt-1">✓ Read from the barcode photo</p>}
          {isbnInvalid && <p className="text-xs text-red-600 mt-1">That number is not a valid ISBN. Check it or clear the box.</p>}
          {!isbn && photos.back && (
            <p className="text-xs text-gray-500 mt-1">Couldn&apos;t read it on this phone — the AI will read it from the photo.</p>
          )}
        </div>

        {/* 3. Condition */}
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-gray-500 mb-2">
            Condition <span className="text-red-500">*</span>
          </p>
          <div className="grid grid-cols-3 gap-2">
            {BOOK_GRADES.map((g) => (
              <button
                key={g}
                onClick={() => setGrade(g)}
                className={`py-3 rounded-lg font-bold border-2 ${grade === g ? 'bg-yellow border-yellow text-black' : 'border-gray-200 text-gray-700'}`}
              >
                {g}
              </button>
            ))}
          </div>
          <p className="text-xs text-gray-500 mt-1">Damaged books (torn, wet, missing pages) — don&apos;t list.</p>
        </div>

        {/* 4. Price */}
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-gray-500 mb-2">
            Price (AED) <span className="text-red-500">*</span>
          </p>
          <div className="grid grid-cols-4 gap-2 mb-2">
            {BOOK_PRICE_TIERS.map((t) => (
              <button
                key={t}
                onClick={() => setPrice(String(t))}
                className={`py-3 rounded-lg font-bold border-2 ${price === String(t) ? 'bg-yellow border-yellow text-black' : 'border-gray-200 text-gray-700'}`}
              >
                {t}
              </button>
            ))}
          </div>
          <input
            value={price}
            onChange={(e) => setPrice(e.target.value.replace(/[^0-9]/g, ''))}
            inputMode="numeric"
            placeholder="Other price (rare / special books)"
            className="w-full px-4 py-3 rounded-lg border border-gray-300"
          />
        </div>

        {/* 5. Note */}
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-gray-500 mb-1">Note (optional)</p>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            placeholder="e.g. signed copy, highlights on a few pages, 1st edition"
            className="w-full px-4 py-3 rounded-lg border border-gray-300"
          />
        </div>
      </main>

      <div className="fixed bottom-0 inset-x-0 bg-white border-t border-gray-200 p-4">
        <button
          onClick={handleSubmit}
          disabled={!canSubmit}
          className="w-full max-w-lg mx-auto block py-4 rounded-lg bg-black text-yellow font-heading text-lg disabled:opacity-30"
        >
          {submitting ? 'Saving…' : 'SAVE BOOK'}
        </button>
      </div>
    </div>
  );
}
