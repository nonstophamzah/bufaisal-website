import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { BookCartProvider } from '@/lib/book-cart';
import { BooksHeader, CartDrawer } from './books-chrome';

// No generic WhatsApp bubble here: book orders go through the cart (or the
// per-book button), whose message starts with "📚 BOOK ORDER" so respond.io
// routes it to the books staff member. A generic bubble would bypass that.
export default function BooksLayout({ children }: { children: React.ReactNode }) {
  return (
    <BookCartProvider>
      <Navbar />
      <BooksHeader />
      <CartDrawer />
      <main className="min-h-screen">{children}</main>
      <Footer variant="books" />
    </BookCartProvider>
  );
}
