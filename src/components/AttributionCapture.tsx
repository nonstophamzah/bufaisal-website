'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { captureFirstTouch } from '@/lib/attribution';

/**
 * Records where a visitor first came from (see src/lib/attribution.ts) so the
 * WhatsApp negotiate pre-fill can carry a `Ref: <CODE>` line.
 *
 * Public routes only — same internal prefix list as MicrosoftClarity.tsx.
 * Runs once per pathname; first touch wins, so re-running on internal
 * navigation is harmless (an internal referrer classifies as DIRECT and never
 * overwrites a stored source).
 */
const INTERNAL_ROUTE_PREFIXES = [
  '/admin',
  '/team',
  '/appliances',
  '/carpenter-tracker',
  '/diesel',
  '/login',
];

function isInternalRoute(pathname: string | null): boolean {
  if (!pathname) return false;
  return INTERNAL_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export default function AttributionCapture() {
  const pathname = usePathname();
  useEffect(() => {
    if (isInternalRoute(pathname)) return;
    try {
      captureFirstTouch();
    } catch {
      // Attribution must never break the page.
    }
  }, [pathname]);
  return null;
}
