'use client';

import Image from 'next/image';
import Link from 'next/link';
import { MessageCircle, Star, Clock } from 'lucide-react';
import { ShopItem } from '@/lib/supabase';
import { buildWhatsAppUrl } from '@/lib/constants';
import { getRefCode, getStoredTouch } from '@/lib/attribution';
import { trackWhatsAppClick } from '@/lib/fbpixel';
import { getItemImageUrl } from '@/lib/item-image';
import { resolvePublicItemFields } from '@/lib/resolve-public-item-fields';
import { getShop } from '@/lib/shops';
import { getEffectivePrice } from '@/lib/effective-fields';

function ConditionBadge({ condition }: { condition: string | null }) {
  if (!condition) return null;
  const map: Record<string, { cls: string; label: string }> = {
    Excellent: { cls: 'bg-green-500 text-white', label: 'Excellent Condition' },
    Good: { cls: 'bg-blue-500 text-white', label: 'Good Condition' },
    Fair: { cls: 'bg-gray-400 text-white', label: 'Fair — Minor Wear' },
    'Brand New': {
      cls: 'bg-gradient-to-r from-yellow to-amber-500 text-black',
      label: 'Brand New — Made by Bu Faisal',
    },
  };
  const badge = map[condition];
  if (!badge) return null;
  return (
    <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${badge.cls}`}>
      {badge.label}
    </span>
  );
}

function isJustArrived(createdAt: string) {
  const diff = Date.now() - new Date(createdAt).getTime();
  return diff < 7 * 24 * 60 * 60 * 1000; // 7 days
}

export default function ItemCard({ item, priority = false }: { item: ShopItem; priority?: boolean }) {
  const imageUrl = getItemImageUrl(item);
  const justArrived = isJustArrived(item.created_at);
  const f = resolvePublicItemFields(item);
  const shop = getShop(item.worker_shop_id);
  const conditionGrade =
    item.admin_condition_grade ?? item.worker_condition_grade;
  const isNegotiable =
    (item.admin_negotiable ?? item.worker_negotiable) !== false;
  const effectivePrice = getEffectivePrice(item);
  const hasPrice = !!effectivePrice && effectivePrice > 0;

  const handleWhatsAppClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    fetch('/api/track-click', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemId: item.id, touch: getStoredTouch() }),
    }).catch(() => {});
    trackWhatsAppClick({ id: item.id, item_name: item.item_name, sale_price: item.sale_price });
    window.location.href = buildWhatsAppUrl(item, getRefCode());
  };

  return (
    <div className="group bg-white rounded-xl border border-gray-200 overflow-hidden hover:shadow-lg transition-shadow">
      <Link href={`/item/${item.id}`}>
        <div className="relative aspect-square bg-gray-100 overflow-hidden">
          <Image
            src={imageUrl}
            alt={f.itemName ?? 'Product image'}
            fill
            className="object-cover group-hover:scale-105 transition-transform duration-300"
            // Grid is `grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4` inside
            // `max-w-7xl px-4 sm:px-6 lg:px-8` (same on the homepage feed and
            // /shop -- both render this through ShopClient).
            //
            // The old value declared plain viewport fractions (50/33/25vw),
            // which ignore the container padding, the grid gap, AND the
            // max-w-7xl cap. On a 390px phone that claimed 195px for a card
            // that measures 169px -- and 195px lands just past the 192px
            // ceiling of the 384 candidate at DPR 2, so every DPR-2 phone
            // downloaded w_640 for a 169px slot. That single 3px overshoot is
            // what made w_640 the top bandwidth consumer. Above 1280px the
            // container stops growing but 25vw keeps climbing, so wide
            // desktops were pulling w_750/w_1080 for a card fixed at 292px.
            //
            // These calc()s are the real column math, verified against
            // measured widths: 390->169, 768->229, 1024->228, 1440->292.
            //
            // The -26px below 767px is -24px of gutter+gap MINUS the card's
            // own 2px `border` (1px each side), which sits between the grid
            // column and this image. The grid column is 171px at 390px wide
            // but the image inside it is 169px. Declaring the column width
            // rather than the image width put the requirement at 513px on a
            // DPR-3 phone -- one pixel past the 512 rung, so iPhones fell
            // back to w_640. Matching the render exactly lands them on w_512.
            //
            // Every clause here declares >= the true rendered width at every
            // viewport in its range; under-declaring would select too small a
            // candidate and render blurry.
            sizes="(max-width: 767px) calc(50vw - 26px), (max-width: 1023px) calc(33.4vw - 27px), (max-width: 1279px) calc(25vw - 28px), 292px"
            priority={priority}
          />
          {/* Just Arrived badge */}
          {justArrived && (
            <span className="absolute top-2 left-2 bg-yellow text-black text-[10px] font-bold px-2 py-0.5 rounded flex items-center gap-1">
              <Clock size={10} />
              Just Arrived
            </span>
          )}
          {/* Shop badge — show only if not overlapping with Just Arrived */}
          {!justArrived && shop?.label && (
            <span className="absolute top-2 left-2 bg-black/70 text-white text-[10px] font-bold px-2 py-0.5 rounded">
              {shop.label}
            </span>
          )}
          {/* Featured star */}
          {item.is_featured && (
            <span className="absolute top-2 right-2">
              <Star size={18} className="text-yellow fill-yellow drop-shadow" />
            </span>
          )}
          {item.is_sold && (
            <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
              <span className="font-heading text-2xl text-white">SOLD</span>
            </div>
          )}
        </div>
      </Link>
      <div className="p-3">
        <Link href={`/item/${item.id}`}>
          <h3 className="font-semibold text-sm line-clamp-1 hover:text-yellow transition-colors">
            {f.itemName}
          </h3>
        </Link>
        <div className="flex flex-wrap items-center gap-1.5 mt-1">
          {f.brand && (
            <span className="text-xs text-muted">{f.brand}</span>
          )}
          <ConditionBadge condition={conditionGrade} />
        </div>
        <div className="flex items-center gap-1.5 mt-1.5">
          <span className="font-bold text-sm">
            {hasPrice ? `AED ${effectivePrice}` : 'Ask Price'}
          </span>
          {hasPrice && (
            isNegotiable ? (
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-yellow text-black">
                Negotiable
              </span>
            ) : (
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-gray-200 text-gray-700">
                Starting Price
              </span>
            )
          )}
        </div>
        <button
          onClick={handleWhatsAppClick}
          className="w-full flex items-center justify-center gap-2 bg-yellow hover:bg-yellow/90 text-black font-bold text-sm py-2.5 rounded-lg mt-2 active:scale-95 transition-all"
        >
          <MessageCircle size={16} />
          NEGOTIATE
        </button>
      </div>
    </div>
  );
}
