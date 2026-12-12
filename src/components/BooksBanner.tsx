'use client';

// Homepage strip linking the furniture site to Faisal Books (launch spec §5).
// Rendered above the homepage feed only (ShopClient `topBanner`); /shop has none.

import Link from 'next/link';
import { BookOpen, ChevronRight } from 'lucide-react';
import { useLang } from '@/lib/lang';

export default function BooksBanner() {
  const { t } = useLang();
  return (
    <Link
      href="/books"
      className="mt-3 mb-5 flex items-center gap-3 rounded-xl bg-yellow text-black px-4 py-3 hover:brightness-95 transition"
    >
      <BookOpen size={22} className="shrink-0" />
      <span className="flex-1">
        <span className="font-heading text-base sm:text-lg block leading-tight">{t('USED BOOKS FROM AED 10', 'كتب مستعملة من 10 دراهم')}</span>
        <span className="text-xs sm:text-sm">{t('Novels, kids, self-help & more — delivered across the UAE', 'روايات، أطفال، تطوير الذات والمزيد — توصيل لكل الإمارات')}</span>
      </span>
      <span className="font-bold text-sm inline-flex items-center whitespace-nowrap">
        {t('Shop books', 'تسوّق الكتب')} <ChevronRight size={16} />
      </span>
    </Link>
  );
}
