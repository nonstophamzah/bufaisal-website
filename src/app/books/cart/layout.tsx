import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: { absolute: 'Your order | Bufaisal Books' },
  robots: { index: false, follow: true },
};

export default function CartLayout({ children }: { children: React.ReactNode }) {
  return children;
}
