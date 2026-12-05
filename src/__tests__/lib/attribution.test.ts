import { describe, it, expect } from 'vitest';
import { classifyTouch, mergeTouch, parseTouch, REF_CODES, REF_SHORT, type Touch } from '@/lib/attribution';
import { buildWhatsAppUrl } from '@/lib/constants';
import type { ShopItem } from '@/lib/supabase';

describe('classifyTouch', () => {
  it('Meta ad with the live UTM format → FB-AD', () => {
    const t = classifyTouch(
      '?utm_source=facebook&utm_medium=paid&utm_campaign=Website%20retargeting&utm_content=WEB-RE-SEP-20-26-1&fbclid=abc',
      'https://l.facebook.com/',
    );
    expect(t.code).toBe('FB-AD');
    expect(t.campaign).toBe('Website retargeting');
    expect(t.content).toBe('WEB-RE-SEP-20-26-1');
  });

  it('Google Ads click id → GG-AD even without UTM', () => {
    expect(classifyTouch('?gclid=xyz', '').code).toBe('GG-AD');
    expect(classifyTouch('?gbraid=xyz', '').code).toBe('GG-AD');
  });

  it('instagram UTM with paid medium → IG-AD, organic → IG', () => {
    expect(classifyTouch('?utm_source=ig&utm_medium=paid_social', '').code).toBe('IG-AD');
    expect(classifyTouch('?utm_source=instagram&utm_medium=social', '').code).toBe('IG');
  });

  it('fbclid without UTM → FB (paid or organic unknown)', () => {
    expect(classifyTouch('?fbclid=abc', '').code).toBe('FB');
  });

  it('referrer-only classification', () => {
    expect(classifyTouch('', 'https://www.google.com/').code).toBe('GG');
    expect(classifyTouch('', 'https://www.google.ae/').code).toBe('GG');
    expect(classifyTouch('', 'https://gemini.google.com/app').code).toBe('AI');
    expect(classifyTouch('', 'https://chatgpt.com/').code).toBe('AI');
    expect(classifyTouch('', 'https://www.bing.com/').code).toBe('SEARCH');
    expect(classifyTouch('', 'https://l.instagram.com/').code).toBe('IG');
    expect(classifyTouch('', 'https://m.facebook.com/').code).toBe('FB');
    expect(classifyTouch('', 'https://some-blog.com/post').code).toBe('REF');
  });

  it('our own WhatsApp loop is WA, never a real source', () => {
    expect(classifyTouch('', 'https://l.wl.co/l?u=x').code).toBe('WA');
    expect(classifyTouch('', 'https://app.respond.io/').code).toBe('WA');
  });

  it('internal navigation and no referrer → DIRECT', () => {
    expect(classifyTouch('', 'https://bufaisal.ae/shop').code).toBe('DIRECT');
    expect(classifyTouch('', '').code).toBe('DIRECT');
  });

  it('clips UTM values to 100 chars', () => {
    const long = 'x'.repeat(300);
    expect(classifyTouch(`?utm_source=facebook&utm_campaign=${long}`, '').campaign).toHaveLength(100);
  });
});

describe('mergeTouch', () => {
  const fbAd: Touch = { code: 'FB-AD' };
  const gg: Touch = { code: 'GG' };
  const direct: Touch = { code: 'DIRECT' };
  const wa: Touch = { code: 'WA' };

  it('first real touch wins', () => {
    expect(mergeTouch(fbAd, gg)).toBe(fbAd);
  });

  it('WhatsApp round-trip never overwrites the original source', () => {
    expect(mergeTouch(gg, wa)).toBe(gg);
    expect(mergeTouch(gg, direct)).toBe(gg);
  });

  it('weak stored touch is upgraded by a real one', () => {
    expect(mergeTouch(direct, fbAd)).toBe(fbAd);
    expect(mergeTouch(wa, gg)).toBe(gg);
  });

  it('no stored touch stores the incoming one', () => {
    expect(mergeTouch(null, direct)).toBe(direct);
  });
});

describe('parseTouch', () => {
  it('rejects unknown codes and garbage', () => {
    expect(parseTouch(encodeURIComponent(JSON.stringify({ code: 'HACK' })))).toBeNull();
    expect(parseTouch('not-json')).toBeNull();
    expect(parseTouch(null)).toBeNull();
  });

  it('round-trips a valid touch', () => {
    const raw = encodeURIComponent(JSON.stringify({ code: 'GG-AD', source: 'google', ts: 1 }));
    expect(parseTouch(raw)).toMatchObject({ code: 'GG-AD', source: 'google', ts: 1 });
  });
});

describe('buildWhatsAppUrl ref code', () => {
  const item = { id: '4cea5546-1da6-48cb-b6c2-bf7a61232278' } as unknown as ShopItem;
  const text = (url: string) => new URL(url).searchParams.get('text') ?? '';

  it('appends the short code to the item link, with no visible Ref line', () => {
    const t = text(buildWhatsAppUrl(item, 'FB-AD'));
    expect(t.endsWith('https://bufaisal.ae/item/4cea5546-1da6-48cb-b6c2-bf7a61232278?s=fa')).toBe(true);
    expect(t).not.toContain('Ref:');
  });

  it('is unchanged when no ref is given', () => {
    expect(text(buildWhatsAppUrl(item))).toMatch(/\/item\/4cea5546-1da6-48cb-b6c2-bf7a61232278$/);
  });

  it('short codes are unique, 2 chars, and cover every RefCode', () => {
    const vals = REF_CODES.map((c) => REF_SHORT[c]);
    expect(new Set(vals).size).toBe(REF_CODES.length);
    vals.forEach((v) => expect(v).toMatch(/^[a-z]{2}$/));
  });
});
