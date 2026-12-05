import { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Privacy Policy | Bu Faisal',
  description: 'How Bu Faisal uses information from visitors to bufaisal.ae and customers who contact us on WhatsApp.',
  alternates: { canonical: '/privacy' },
};

const sections: { title: string; body: string[] }[] = [
  {
    title: 'What we collect on this website',
    body: [
      'We use cookies and similar tools from Google Analytics, Meta (Facebook) and Microsoft Clarity to understand how visitors use the website, such as which pages are viewed and how long visits last.',
      'We also note how you found our website (for example a Facebook ad, Google search or Instagram) so we can improve our service and understand which advertising works. This is stored in a small cookie on your device for up to 90 days.',
    ],
  },
  {
    title: 'When you contact us on WhatsApp',
    body: [
      'If you message us on WhatsApp, we receive your phone number, your name as shown on WhatsApp, and the messages you send. We use these only to answer your enquiry, arrange your purchase or delivery, and keep a record of our conversation.',
      'The link in the message you send from our website includes a short code showing how you found us. We save it with your contact so we know which channels bring us customers.',
    ],
  },
  {
    title: 'How we use this information',
    body: [
      'To answer your questions, sell and deliver items, improve our website and service, and decide where to advertise. We do not sell your personal information.',
    ],
  },
  {
    title: 'Your choices',
    body: [
      'You can block or delete cookies in your browser settings at any time. The website will still work.',
      'To ask what information we hold about you, or to have it deleted, message us on WhatsApp at +971 58 593 2499.',
    ],
  },
];

export default function PrivacyPage() {
  return (
    <div className="pt-24 pb-16">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
        <h1 className="font-heading text-4xl md:text-5xl mb-2">PRIVACY POLICY</h1>
        <p className="text-gray-500 text-sm mb-10">Bu Faisal General Trading LLC · Last updated 5 December 2026</p>
        <div className="space-y-8">
          {sections.map((s) => (
            <section key={s.title}>
              <h2 className="font-heading text-2xl mb-3">{s.title.toUpperCase()}</h2>
              <div className="space-y-3 text-gray-700 leading-relaxed">
                {s.body.map((p) => (
                  <p key={p}>{p}</p>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
