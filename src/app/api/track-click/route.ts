import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { rateLimit } from '@/lib/rate-limit';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { parseTouch } from '@/lib/attribution';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: NextRequest) {
  try {
    // Rate limit: 60 requests per minute per IP
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0] || 'unknown';
    const { allowed } = rateLimit(`track-${ip}`, 60, 60_000);
    if (!allowed) {
      return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
    }

    const { itemId, touch } = await request.json();

    if (!itemId || typeof itemId !== 'string' || !UUID_RE.test(itemId)) {
      return NextResponse.json({ error: 'Invalid itemId' }, { status: 400 });
    }

    await supabase.rpc('increment_whatsapp_clicks', { item_id: itemId });

    // First-touch source log (migration 025). Best-effort: a missing table or
    // a bad payload must never fail the click count above. The touch object is
    // re-validated through parseTouch(): unknown codes are dropped, strings are
    // clipped to 100 chars.
    const t = touch ? parseTouch(encodeURIComponent(JSON.stringify(touch))) : null;
    if (t) {
      try {
        await supabaseAdmin.from('whatsapp_click_sources').insert({
          item_id: itemId,
          ref_code: t.code,
          utm_source: t.source ?? null,
          utm_medium: t.medium ?? null,
          utm_campaign: t.campaign ?? null,
          utm_content: t.content ?? null,
          landing_path: t.landing ?? null,
          first_touch_at: t.ts ? new Date(t.ts).toISOString() : null,
        });
      } catch {
        // ignore — attribution logging is non-critical
      }
    }

    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
