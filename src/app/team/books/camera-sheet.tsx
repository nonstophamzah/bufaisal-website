'use client';

// In-page camera for book uploads (2026-12-13, from the 3-book upload test):
//  - Live barcode scanning BEFORE the photo is taken, so the ISBN appears
//    the moment the barcode is in view (was ~5–6 s after upload).
//    Native BarcodeDetector where it exists (Android Chrome); @zxing/browser
//    elsewhere (iPhone Safari has no BarcodeDetector). zxing is loaded only
//    when the camera opens.
//  - Shutter grabs a frame straight from the video, already shrunk to
//    1600px JPEG — no iOS "Use Photo" step, no separate compression pass.
//  - "Phone camera" falls back to the normal file picker (camera denied,
//    old phone, or a photo that needs the native camera's focus/flash).
// A sticker over the barcode can't be scanned by anything; then the AI
// still reads the printed ISBN from the back photo after upload.

import { useEffect, useRef, useState } from 'react';
import { Camera, Check, ImageIcon, Loader2, X } from 'lucide-react';
import { isValidIsbn, normalizeIsbn } from '@/lib/books';

export type CameraSlot = 'back' | 'front' | 'extra';

const SLOT_TEXT: Record<CameraSlot, { title: string; hint: string }> = {
  back: { title: 'BACK COVER', hint: 'Point at the barcode — the ISBN fills in by itself' },
  front: { title: 'FRONT COVER', hint: 'Whole cover in the frame, title readable' },
  extra: { title: 'EXTRA PHOTO', hint: 'Spine, damage or inside page' },
};

const MAX_EDGE = 1600;

function asIsbn(raw: string): string | null {
  const n = normalizeIsbn(raw);
  return /^97[89]/.test(n) && isValidIsbn(n) ? n : null;
}

export default function CameraSheet({
  slot,
  scan,
  scannedIsbn,
  onCapture,
  onIsbn,
  onNative,
  onSlot,
  onClose,
}: {
  slot: CameraSlot;
  /** Scan for a barcode (back cover, no ISBN yet). */
  scan: boolean;
  scannedIsbn: string;
  onCapture: (slot: CameraSlot, photo: Blob) => void;
  onIsbn: (isbn: string) => void;
  /** Open the phone's own camera / picker for this slot instead. */
  onNative: (slot: CameraSlot) => void;
  onSlot: (slot: CameraSlot) => void;
  onClose: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState('');
  const [flash, setFlash] = useState(false);
  const onIsbnRef = useRef(onIsbn);
  onIsbnRef.current = onIsbn;

  // Start the rear camera once for the whole sheet (all three photos).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setFailed('This phone can’t open the camera here.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const v = videoRef.current;
        if (v) {
          v.srcObject = stream;
          await v.play().catch(() => {});
          setReady(true);
        }
      } catch {
        setFailed('Camera blocked. Allow camera access, or use the phone camera.');
      }
    })();
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, []);

  // Live barcode scan while the back cover is in view.
  useEffect(() => {
    if (!ready || !scan || !videoRef.current) return;
    const video = videoRef.current;
    let stopped = false;
    let stop: (() => void) | null = null;
    const found = (raw: string) => {
      const isbn = asIsbn(raw);
      if (!isbn || stopped) return;
      stopped = true;
      navigator.vibrate?.(60);
      onIsbnRef.current(isbn);
      stop?.();
    };

    const Native = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => { detect: (s: CanvasImageSource) => Promise<Array<{ rawValue: string }>> } }).BarcodeDetector;
    if (Native) {
      const det = new Native({ formats: ['ean_13'] });
      const timer = window.setInterval(async () => {
        if (stopped || video.readyState < 2) return;
        try {
          const codes = await det.detect(video);
          for (const c of codes) found(c.rawValue);
        } catch {
          /* keep trying */
        }
      }, 250);
      stop = () => window.clearInterval(timer);
    } else {
      (async () => {
        try {
          const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
            import('@zxing/browser'),
            import('@zxing/library'),
          ]);
          if (stopped) return;
          const hints = new Map();
          hints.set(DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13]);
          const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 150 });
          const controls = await reader.decodeFromVideoElement(video, (result) => {
            if (result) found(result.getText());
          });
          if (stopped) controls.stop();
          else stop = () => controls.stop();
        } catch (err) {
          console.error('[camera] barcode scanner failed to start', err);
        }
      })();
    }
    return () => {
      stopped = true;
      stop?.();
    };
  }, [ready, scan]);

  const shoot = () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const scale = Math.min(1, MAX_EDGE / Math.max(v.videoWidth, v.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(v.videoWidth * scale);
    canvas.height = Math.round(v.videoHeight * scale);
    canvas.getContext('2d')?.drawImage(v, 0, 0, canvas.width, canvas.height);
    setFlash(true);
    window.setTimeout(() => setFlash(false), 120);
    canvas.toBlob((blob) => blob && onCapture(slot, blob), 'image/jpeg', 0.82);
  };

  const text = SLOT_TEXT[slot];
  return (
    <div className="fixed inset-0 z-50 bg-black text-white flex flex-col" role="dialog" aria-label="Camera">
      {/* Top: which photo + slot switcher */}
      <div className="flex items-center gap-2 px-3 pt-3 pb-2">
        {(['back', 'front', 'extra'] as const).map((s) => (
          <button
            key={s}
            onClick={() => onSlot(s)}
            className={`px-3 py-1.5 rounded-full text-xs font-bold ${s === slot ? 'bg-yellow text-black' : 'bg-white/15'}`}
          >
            {s === 'back' ? 'Back' : s === 'front' ? 'Front' : 'Extra'}
          </button>
        ))}
        <button onClick={onClose} className="ml-auto p-2" aria-label="Close camera">
          <X size={22} />
        </button>
      </div>

      <div className="relative flex-1 overflow-hidden">
        <video ref={videoRef} playsInline muted autoPlay className="absolute inset-0 w-full h-full object-cover" />
        {flash && <div className="absolute inset-0 bg-white/70" />}
        {!ready && !failed && (
          <div className="absolute inset-0 flex items-center justify-center">
            <Loader2 className="animate-spin" />
          </div>
        )}
        {failed && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center gap-4">
            <p>{failed}</p>
            <button onClick={() => onNative(slot)} className="px-5 py-3 rounded-lg bg-yellow text-black font-bold">
              Use phone camera
            </button>
          </div>
        )}
        {ready && slot === 'back' && (
          <div className="absolute inset-x-8 top-1/2 -translate-y-1/2 h-28 rounded-xl border-2 border-yellow/80 pointer-events-none" />
        )}
        <div className="absolute top-3 inset-x-3 text-center">
          <p className="font-heading text-lg drop-shadow">{text.title}</p>
          <p className="text-xs drop-shadow">{text.hint}</p>
        </div>
        {slot === 'back' && (scannedIsbn || scan) && ready && (
          <div
            className={`absolute bottom-4 inset-x-6 rounded-lg px-3 py-2 text-center text-sm font-bold ${scannedIsbn ? 'bg-green-600' : 'bg-black/60'}`}
          >
            {scannedIsbn ? (
              <span className="inline-flex items-center gap-1">
                <Check size={16} /> ISBN {scannedIsbn} — now take the photo
              </span>
            ) : (
              'Looking for the barcode…'
            )}
          </div>
        )}
      </div>

      {/* Bottom: phone camera · shutter · done */}
      <div className="flex items-center justify-between px-6 py-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <button onClick={() => onNative(slot)} className="flex flex-col items-center text-xs gap-1 w-16" aria-label="Use phone camera">
          <ImageIcon size={22} />
          Phone camera
        </button>
        <button
          onClick={shoot}
          disabled={!ready}
          className="w-20 h-20 rounded-full bg-white border-4 border-yellow disabled:opacity-40 flex items-center justify-center"
          aria-label="Take photo"
        >
          <Camera className="text-black" size={28} />
        </button>
        <button onClick={onClose} className="w-16 text-sm font-bold">
          Done
        </button>
      </div>
    </div>
  );
}
