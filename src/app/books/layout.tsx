import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';

// No generic WhatsApp bubble here: every book has its own book-specific
// WhatsApp button (first line "📚 BOOK ORDER" so respond.io can route it to
// the books staff member). A generic bubble would open an unrouted chat.
export default function BooksLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Navbar />
      <main className="min-h-screen">{children}</main>
      <Footer />
    </>
  );
}
