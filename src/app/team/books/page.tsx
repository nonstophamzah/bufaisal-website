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

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import imageCompression from 'browser-image-compression';
import { BookOpen, Camera, Check, Loader2, LogOut, X } from 'lucide-react';
import CameraSheet from './camera-sheet';
import { BOOK_GRADES, BOOK_PRICE_TIERS, bookGradeLabel, cleanShelfLocation, isValidIsbn, normalizeIsbn, type BookGrade } from '@/lib/books';
import {
  DEFAULT_PRICING_SETTINGS,
  normalizeFormat,
  priceNeedsApproval,
  suggestBookPrice,
  type PricingSettings,
} from '@/lib/book-pricing';

/** Pricing facts returned by /api/team/books/isbn. */
interface LookupFacts {
  format: string | null;
  lookupCategories: string[];
  title: string | null;
  publisher?: string | null;
  publishedDate: string | null;
  pageCount: number | null;
  language: string | null;
  listPriceAed: number | null;
  googleRatings: number | null;
  wantToRead: number | null;
  aiPopular?: boolean | null;
  aiPopularReason?: string | null;
}

const SHELF_KEY = 'bufaisal_books_last_shelf';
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
  // Per-slot upload state: the worker can shoot the next photo while the
  // previous one compresses + uploads in the background (2026-12-12).
  const [uploading, setUploading] = useState<Record<Slot, boolean>>({ back: false, front: false, extra: false });
  const [previews, setPreviews] = useState<Record<Slot, string>>({ back: '', front: '', extra: '' });
  const [isbnBusy, setIsbnBusy] = useState(false);
  const [bookPreview, setBookPreview] = useState<{ title: string | null; author: string | null; found: boolean } | null>(null);
  const [isbn, setIsbn] = useState('');
  const isbnValueRef = useRef('');
  isbnValueRef.current = isbn;
  // In-page camera (2026-12-13): which photo it's taking, or null = closed.
  const [cameraSlot, setCameraSlot] = useState<Slot | null>(null);
  const nativeInputRef = useRef<HTMLInputElement>(null);
  const nativeSlotRef = useRef<Slot>('back');
  // Price tiers only; the free-text box appears after tapping "Custom".
  const [customPrice, setCustomPrice] = useState(false);
  const [isbnSource, setIsbnSource] = useState<'' | 'scanned' | 'ai' | 'typed'>('');
  const [grade, setGrade] = useState<BookGrade | ''>('');
  const [price, setPrice] = useState('');
  // Suggested price (launch spec §3): lookup facts + settings from the ISBN
  // preview; the same suggestBookPrice() the AI job and admin use.
  const [facts, setFacts] = useState<LookupFacts | null>(null);
  const [pricing, setPricing] = useState<PricingSettings>(DEFAULT_PRICING_SETTINGS);
  const [format, setFormat] = useState<'' | 'Paperback' | 'Hardcover'>('');
  const [listPrice, setListPrice] = useState('');
  const [priceTouched, setPriceTouched] = useState(false);
  const [keepOverride, setKeepOverride] = useState(false);
  const [note, setNote] = useState('');
  // Shelf/box stays filled between books — a worker uploads a whole shelf
  // in a row. Remembered on this phone.
  const [shelf, setShelf] = useState('');
  useEffect(() => {
    try {
      setShelf(localStorage.getItem(SHELF_KEY) ?? '');
    } catch {
      /* storage blocked — worker types it */
    }
  }, []);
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

  // Look up an ISBN (typed / scanned) or read it off the back photo, so the
  // worker sees the number AND the title before saving.
  const previewIsbn = useCallback(async (input: { isbn?: string; photo_url?: string }) => {
    const token = sessionStorage.getItem(SHOP_TOKEN_KEY);
    if (!token) return;
    setIsbnBusy(true);
    try {
      const res = await fetch('/api/team/books/isbn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(input),
      });
      const data = await res.json().catch(() => ({}));
      if (data.isbn) {
        setIsbn((cur) => (input.photo_url && cur ? cur : data.isbn));
        if (input.photo_url) setIsbnSource((cur) => (cur === 'typed' ? cur : 'ai'));
        setBookPreview({ title: data.title, author: data.author, found: !!data.title });
        setFacts(data.facts ?? null);
        if (data.pricing) setPricing(data.pricing);
      } else if (input.isbn) {
        setBookPreview({ title: null, author: null, found: false });
        setFacts(null);
      }
    } catch {
      /* preview is a convenience — the background job still reads the ISBN */
    }
    setIsbnBusy(false);
  }, []);

  // Typed / Bluetooth-scanned ISBN → look it up once it's a valid number.
  useEffect(() => {
    if (isbnSource !== 'typed' && isbnSource !== 'scanned') return;
    const n = normalizeIsbn(isbn);
    if (!isValidIsbn(n)) {
      setBookPreview(null);
      setFacts(null);
      return;
    }
    const tmr = setTimeout(() => previewIsbn({ isbn: n }), 400);
    return () => clearTimeout(tmr);
  }, [isbn, isbnSource, previewIsbn]);

  // Photos are PERMANENT once uploaded (same rule as furniture — never
  // auto-delete from Cloudinary). `compress` is false for in-page camera
  // shots: they're already 1600px JPEGs.
  const uploadPhoto = async (slot: Slot, photo: Blob, compress: boolean) => {
    setError('');
    setSuccess(false);
    setUploading((u) => ({ ...u, [slot]: true }));
    setPhotos((p) => ({ ...p, [slot]: '' }));
    // Show the photo instantly; the upload carries on behind it.
    setPreviews((p) => {
      if (p[slot]) URL.revokeObjectURL(p[slot]);
      return { ...p, [slot]: URL.createObjectURL(photo) };
    });

    // Picked file (not live-scanned): try the on-device barcode reader.
    const onDevice =
      slot === 'back' && compress && !normalizeIsbn(isbnValueRef.current) && photo instanceof File
        ? detectIsbnOnDevice(photo)
        : Promise.resolve(null);
    void onDevice.then((found) => {
      if (found) {
        setIsbn((cur) => cur || found);
        setIsbnSource((cur) => cur || 'scanned');
      }
    });

    let payload: Blob = photo;
    if (compress || photo.size > 450_000) {
      try {
        payload = await imageCompression(photo as File, {
          maxSizeMB: 0.3, // ~300 KB (scale spec 2026-12-13)
          maxWidthOrHeight: 1600,
          useWebWorker: true,
          fileType: 'image/jpeg',
          libURL: '/browser-image-compression.js',
        });
      } catch {
        payload = photo;
      }
    }

    const form = new FormData();
    form.append('file', payload, `${slot}.jpg`);
    form.append('upload_preset', 'bufaisal_unsigned');
    try {
      const res = await fetch(
        `https://api.cloudinary.com/v1_1/${process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME}/image/upload`,
        { method: 'POST', body: form }
      );
      const data = await res.json();
      if (data.secure_url) {
        setPhotos((p) => ({ ...p, [slot]: data.secure_url }));
        // Still no ISBN (sticker over the barcode, bad light)? Have the AI
        // read the printed number off the photo.
        if (slot === 'back' && !(await onDevice) && !normalizeIsbn(isbnValueRef.current)) {
          void previewIsbn({ photo_url: data.secure_url });
        }
      } else {
        setError('Photo upload failed. Retake that photo.');
      }
    } catch {
      setError('Photo upload failed. Check internet and retake that photo.');
    }
    setUploading((u) => ({ ...u, [slot]: false }));
  };

  // Phone's own camera / picker (fallback from the in-page camera).
  const openNative = (slot: Slot) => {
    nativeSlotRef.current = slot;
    setCameraSlot(null);
    nativeInputRef.current?.click();
  };
  const handleNativeFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void uploadPhoto(nativeSlotRef.current, file, true);
  };

  // In-page camera: after the back cover go straight to the front; after the
  // front, close. The worker shoots both covers without leaving the camera.
  const onCameraCapture = (slot: Slot, photo: Blob) => {
    void uploadPhoto(slot, photo, false);
    if (slot === 'back') setCameraSlot(photos.front || previews.front ? null : 'front');
    else setCameraSlot(null);
  };
  const onLiveIsbn = (found: string) => {
    if (normalizeIsbn(isbnValueRef.current)) return;
    setIsbn(found);
    setIsbnSource('scanned'); // the typed/scanned effect looks it up at once
  };

  const listNum = Number(listPrice);
  const listValid = listPrice.trim() !== '' && Number.isInteger(listNum) && listNum > 0;
  const lookupFormat = normalizeFormat(facts?.format);
  const suggestion = useMemo(() => {
    if (!grade) return null;
    const f = {
      condition: grade,
      format: lookupFormat ?? (format || null),
      categories: [] as string[],
      lookupCategories: facts?.lookupCategories ?? [],
      title: facts?.title ?? bookPreview?.title ?? null,
      publisher: facts?.publisher ?? null,
      publishedDate: facts?.publishedDate ?? null,
      pageCount: facts?.pageCount ?? null,
      language: facts?.language ?? null,
      listPriceAed: listValid ? listNum : facts?.listPriceAed ?? null,
      googleRatings: facts?.googleRatings ?? null,
      wantToRead: facts?.wantToRead ?? null,
      aiPopular: facts?.aiPopular ?? null,
      aiPopularReason: facts?.aiPopularReason ?? null,
    };
    const sug = suggestBookPrice(f, pricing);
    return { ...sug, facts: f };
  }, [grade, lookupFormat, format, facts, bookPreview, listValid, listNum, pricing]);

  // Pre-select the suggestion until the worker picks a price themselves.
  useEffect(() => {
    if (!priceTouched && suggestion?.price) setPrice(String(suggestion.price));
  }, [suggestion?.price, priceTouched]);

  const priceNum = Number(price);
  const priceValid = price.trim() !== '' && Number.isInteger(priceNum) && priceNum >= 1;
  const isbnNorm = normalizeIsbn(isbn);
  const isbnInvalid = isbnNorm.length > 0 && !isValidIsbn(isbnNorm);
  const anyUploading = uploading.back || uploading.front || uploading.extra;
  const shelfClean = cleanShelfLocation(shelf);
  const canSubmit =
    !!shelfClean &&
    !(suggestion?.keepInStore && !keepOverride) &&
    !(grade === 'New' && !listValid) &&
    !!photos.back && !!photos.front && !!grade && priceValid && !isbnInvalid && !anyUploading && !submitting;

  // Why Save is greyed out — shown on the button itself.
  const missingStep = !photos.back
    ? uploading.back ? 'uploading back…' : 'add back photo'
    : !photos.front
      ? uploading.front ? 'uploading front…' : 'add front photo'
      : anyUploading
        ? 'uploading…'
        : !grade
          ? 'pick condition'
          : grade === 'New' && !listValid
            ? 'add sticker price'
            : !priceValid
              ? 'pick price'
              : !shelfClean
                ? 'add shelf / box'
                : suggestion?.keepInStore && !keepOverride
                  ? 'keep in store'
                  : isbnInvalid
                    ? 'fix ISBN'
                    : '';

  const resetForm = () => {
    setPhotos({ back: '', front: '', extra: '' });
    setPreviews((p) => {
      Object.values(p).forEach((u) => u && URL.revokeObjectURL(u));
      return { back: '', front: '', extra: '' };
    });
    setBookPreview(null);
    setIsbn('');
    setIsbnSource('');
    setGrade('');
    setPrice('');
    setFacts(null);
    setFormat('');
    setListPrice('');
    setPriceTouched(false);
    setCustomPrice(false);
    setKeepOverride(false);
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
            worker_list_price_aed: listValid ? listNum : null,
            worker_format: lookupFormat ? null : format || null,
            keep_in_store_override: !!suggestion?.keepInStore && keepOverride,
            worker_note: note,
            shelf_location: shelfClean,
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
        try {
          if (shelfClean) localStorage.setItem(SHELF_KEY, shelfClean);
        } catch {
          /* ignore */
        }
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

  // A plain render function, NOT a component. As `<PhotoSlot/>` (a component
  // defined inside this one) React saw a new component type on every render
  // and remounted the slot — so when the back photo finished uploading while
  // the camera was open for the front, the front <input> was destroyed and
  // the photo the worker just took was dropped. (Bug found 2026-12-12.)
  const renderPhotoSlot = ({ slot, label, hint, required }: { slot: Slot; label: string; hint: string; required?: boolean }) => {
    const shown = previews[slot] || photos[slot];
    return (
      <div>
        <p className="text-xs font-bold uppercase tracking-wide text-gray-500 mb-1">
          {label} {required ? <span className="text-red-500">*</span> : <span className="text-gray-400">(optional)</span>}
        </p>
        {shown ? (
          <div className="relative aspect-[3/4] rounded-xl overflow-hidden bg-gray-100">
            <img src={shown} alt={label} className="w-full h-full object-cover" />
            {uploading[slot] ? (
              <span className="absolute bottom-1 inset-x-1 text-[10px] font-bold text-center bg-black/70 text-white rounded py-0.5 inline-flex items-center justify-center gap-1">
                <Loader2 size={10} className="animate-spin" /> Uploading
              </span>
            ) : photos[slot] ? (
              <span className="absolute bottom-1 inset-x-1 text-[10px] font-bold text-center bg-green-600 text-white rounded py-0.5">✓ Uploaded</span>
            ) : (
              <span className="absolute bottom-1 inset-x-1 text-[10px] font-bold text-center bg-red-600 text-white rounded py-0.5">Failed — retake</span>
            )}
            <button
              onClick={() => setCameraSlot(slot)}
              className="absolute top-2 right-2 bg-black/70 text-white rounded-full p-1.5"
              aria-label={`Retake ${label}`}
            >
              <Camera size={14} />
            </button>
            {!uploading[slot] && (
              <button
                onClick={() => {
                  setPhotos((p) => ({ ...p, [slot]: '' }));
                  setPreviews((p) => ({ ...p, [slot]: '' }));
                }}
                className="absolute top-2 left-2 bg-black/70 text-white rounded-full p-1.5"
                aria-label={`Remove ${label}`}
              >
                <X size={14} />
              </button>
            )}
          </div>
        ) : (
          <button
            onClick={() => setCameraSlot(slot)}
            className="w-full flex flex-col items-center justify-center aspect-[3/4] rounded-xl border-2 border-dashed border-gray-300 bg-gray-50 text-center p-2"
          >
            <Camera className="text-gray-500" />
            <span className="text-xs text-gray-500 mt-2">{hint}</span>
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-white pb-32">
      <input ref={nativeInputRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={handleNativeFile} />
      {cameraSlot && (
        <CameraSheet
          slot={cameraSlot}
          scan={cameraSlot === 'back' && !normalizeIsbn(isbn)}
          scannedIsbn={isbnSource === 'scanned' ? normalizeIsbn(isbn) : ''}
          onCapture={onCameraCapture}
          onIsbn={onLiveIsbn}
          onNative={openNative}
          onSlot={setCameraSlot}
          onClose={() => setCameraSlot(null)}
        />
      )}
      <header className="sticky top-0 z-10 bg-black text-white px-4 py-3 flex items-center justify-between">
        <div>
          <p className="font-heading text-lg leading-none">ADD BOOK</p>
          <p className="text-xs text-gray-400 mt-1">
            {workerName}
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
          {renderPhotoSlot({ slot: 'back', label: 'Back', hint: 'Back cover — barcode visible', required: true })}
          {renderPhotoSlot({ slot: 'front', label: 'Front', hint: 'Front cover', required: true })}
          {renderPhotoSlot({ slot: 'extra', label: 'Extra', hint: 'Spine / damage / inside' })}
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
            placeholder="Fills in after the back photo — or type it"
            className={`w-full px-4 py-3 rounded-lg border text-lg tracking-wider ${isbnInvalid ? 'border-red-400' : 'border-gray-300'}`}
          />
          {isbnBusy && (
            <p className="text-xs text-gray-600 mt-1 inline-flex items-center gap-1">
              <Loader2 size={12} className="animate-spin" /> Reading the barcode…
            </p>
          )}
          {!isbnBusy && bookPreview?.found && (
            <p className="text-sm text-green-800 mt-1">
              ✓ <b>{bookPreview.title}</b>
              {bookPreview.author ? ` — ${bookPreview.author}` : ''}
              <span className="block text-xs text-gray-500">Wrong book? Fix the number above.</span>
            </p>
          )}
          {!isbnBusy && bookPreview && !bookPreview.found && isValidIsbn(isbnNorm) && (
            <p className="text-xs text-orange-700 mt-1">
              Number looks valid but the book isn&apos;t in the online catalogue — that&apos;s OK, save it anyway.
            </p>
          )}
          {isbnInvalid && <p className="text-xs text-red-600 mt-1">That number is not a valid ISBN. Check it or clear the box.</p>}
          {!isbn && photos.back && !isbnBusy && (
            <p className="text-xs text-gray-500 mt-1">Couldn&apos;t read the barcode. Type the number under it (starts with 978), or save without it.</p>
          )}
        </div>

        {/* 3. Condition */}
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-gray-500 mb-2">
            Condition <span className="text-red-500">*</span>
          </p>
          <div className="grid grid-cols-2 gap-2">
            {BOOK_GRADES.map((g) => (
              <button
                key={g}
                onClick={() => setGrade(g)}
                className={`py-3 rounded-lg font-bold border-2 ${grade === g ? 'bg-yellow border-yellow text-black' : 'border-gray-200 text-gray-700'}`}
              >
                {bookGradeLabel(g)}
              </button>
            ))}
          </div>
          <p className="text-xs text-gray-500 mt-1">Damaged books (torn, wet, missing pages) — don&apos;t list.</p>
        </div>

        {/* Shelf / box — where this copy lives, so it can be found for an order */}
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-gray-500 mb-1">
            Shelf / box <span className="text-red-500">*</span>
          </p>
          <input
            value={shelf}
            onChange={(e) => setShelf(e.target.value.toUpperCase())}
            maxLength={30}
            autoCapitalize="characters"
            placeholder="e.g. B3 or BOX 12"
            className={`w-full px-4 py-3 rounded-lg border text-lg tracking-wider ${shelf && !shelfClean ? 'border-red-400' : 'border-gray-300'}`}
          />
          <p className="text-xs text-gray-500 mt-1">Where you are putting this book. It stays filled for the next book.</p>
        </div>

        {/* Format — only when the lookup doesn't know it */}
        {!lookupFormat && (
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-gray-500 mb-2">Cover</p>
            <div className="grid grid-cols-2 gap-2">
              {(['Paperback', 'Hardcover'] as const).map((fm) => (
                <button
                  key={fm}
                  onClick={() => setFormat(format === fm ? '' : fm)}
                  className={`py-3 rounded-lg font-bold border-2 ${format === fm ? 'bg-yellow border-yellow text-black' : 'border-gray-200 text-gray-700'}`}
                >
                  {fm}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Sticker / new price — required for New / sealed */}
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-gray-500 mb-1">
            Price on sticker / new price (AED){' '}
            {grade === 'New' ? <span className="text-red-500">*</span> : <span className="text-gray-400">(optional)</span>}
          </p>
          <input
            value={listPrice}
            onChange={(e) => setListPrice(e.target.value.replace(/[^0-9]/g, ''))}
            inputMode="numeric"
            placeholder="e.g. 70"
            className="w-full px-4 py-3 rounded-lg border border-gray-300 text-base"
          />
        </div>

        {/* Popular banner (only once popularity is switched on in admin) */}
        {suggestion?.popular && (
          <div className="rounded-xl bg-yellow border-2 border-black p-4 text-center">
            <p className="font-heading text-xl">⭐ POPULAR BOOK</p>
            <p className="font-bold">Put it on the Popular shelf</p>
            {suggestion.popularReason && <p className="text-xs mt-1">{suggestion.popularReason}</p>}
          </div>
        )}

        {/* Keep in store */}
        {suggestion?.keepInStore && (
          <div className={`rounded-xl border-2 p-4 ${keepOverride ? 'border-gray-300 bg-gray-50' : 'border-red-500 bg-red-50'}`}>
            <p className="font-heading text-lg text-red-700">KEEP IN STORE</p>
            <p className="text-sm text-red-700">{suggestion.reason.replace(/^Keep in store: /, '')} — sell it in the shop, not online.</p>
            <button
              onClick={() => setKeepOverride((v) => !v)}
              className={`mt-3 w-full py-3 rounded-lg font-bold border-2 ${keepOverride ? 'bg-black text-yellow border-black' : 'border-red-400 text-red-700'}`}
            >
              {keepOverride ? '✓ Listing online anyway' : 'List online anyway'}
            </button>
          </div>
        )}

        {/* 4. Price */}
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-gray-500 mb-2">
            Price (AED) <span className="text-red-500">*</span>
          </p>
          <div className="grid grid-cols-4 gap-2 mb-2">
            {BOOK_PRICE_TIERS.map((t) => (
              <button
                key={t}
                onClick={() => {
                  setPrice(String(t));
                  setPriceTouched(true);
                  setCustomPrice(false);
                }}
                className={`py-3 rounded-lg font-bold border-2 ${!customPrice && price === String(t) ? 'bg-yellow border-yellow text-black' : 'border-gray-200 text-gray-700'}`}
              >
                {t}
              </button>
            ))}
            <button
              onClick={() => {
                setCustomPrice(true);
                setPriceTouched(true);
              }}
              className={`py-3 rounded-lg font-bold border-2 ${customPrice ? 'bg-yellow border-yellow text-black' : 'border-gray-200 text-gray-700'}`}
            >
              Custom
            </button>
          </div>
          {customPrice && (
            <input
              value={price}
              onChange={(e) => setPrice(e.target.value.replace(/[^0-9]/g, ''))}
              inputMode="numeric"
              autoFocus
              placeholder="Type the price in AED"
              className="w-full px-4 py-3 rounded-lg border border-gray-300 text-base"
            />
          )}
          {suggestion && !suggestion.keepInStore && (
            <p className="text-xs text-gray-600 mt-2">
              💡 Suggested {suggestion.reason}
              {priceTouched && suggestion.price !== priceNum && (
                <button onClick={() => { setPrice(String(suggestion.price)); setPriceTouched(false); setCustomPrice(false); }} className="ml-2 underline font-bold">
                  Use AED {suggestion.price}
                </button>
              )}
            </p>
          )}
          {suggestion && priceValid && priceNeedsApproval(priceNum, { ...suggestion.facts, kind: suggestion.kind }, pricing).length > 0 && (
            <p className="text-xs font-bold text-orange-700 mt-1">
              ⚠ {priceNeedsApproval(priceNum, { ...suggestion.facts, kind: suggestion.kind }, pricing).join(' · ')} — admin must approve this price.
            </p>
          )}
          {grade === 'New' && !listValid && <p className="text-xs text-red-600 mt-1">Enter the sticker / new price above for a New / sealed book.</p>}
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

      <div className="fixed bottom-0 inset-x-0 z-20 bg-white border-t border-gray-200 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <button
          onClick={handleSubmit}
          disabled={!canSubmit}
          className="w-full max-w-lg mx-auto block py-4 rounded-lg bg-black text-yellow font-heading text-lg disabled:opacity-30"
        >
          {submitting ? 'Saving…' : canSubmit ? 'SAVE BOOK' : `SAVE BOOK · ${missingStep}`}
        </button>
      </div>
    </div>
  );
}
