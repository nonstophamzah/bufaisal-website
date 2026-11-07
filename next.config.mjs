/** @type {import('next').NextConfig} */
const nextConfig = {
  // Phase 4: ensure the listing-generator prompt is bundled with the API
  // function. fs.readFileSync(process.cwd(), 'lib/prompts/...') is invisible
  // to Next.js's file tracer, so we add an explicit hint or Vercel ships the
  // function without the .md file and reads blow up at runtime.
  experimental: {
    outputFileTracingIncludes: {
      '/api/items/[id]/generate-listing': ['./lib/prompts/listing-generator-v1.md'],
    },
  },
  images: {
    // Custom loader bypasses /_next/image entirely so we don't hit
    // Vercel's image-optimization quota (Hobby tier returns HTTP 402
    // once the monthly limit is exhausted, which broke every Cloudinary
    // thumbnail site-wide on 2026-05-09). The loader injects Cloudinary
    // transformations directly into res.cloudinary.com URLs, which
    // Cloudinary serves from its own CDN for free at our volume.
    // remotePatterns is kept for next dev validation and any leftover
    // <Image> calls that bypass our loader.
    loader: 'custom',
    loaderFile: './src/lib/cloudinary-loader.ts',
    // Quota control (2026-09-20): Cloudinary was running 137% over plan.
    // Next's DEFAULTS were in force here (deviceSizes up to 3840,
    // imageSizes down to 16), and every entry in these arrays becomes a
    // srcset candidate — i.e. a distinct Cloudinary derived asset that
    // gets generated, stored and billed the first time any browser asks
    // for it. The 1920/2048/3840 rungs existed purely for hi-DPI desktop
    // and were by far the most expensive transformations we were paying
    // for. Nothing on this site needs a >1200px delivery: the widest
    // real slot is the /item/[id] hero at 50vw on desktop, and the
    // lightbox asks for w_1600 explicitly through the loader (which
    // bypasses these arrays entirely). Shrinking imageSizes to the two
    // rungs the thumbnails actually land on cuts the long tail as well.
    // c_limit means a capped width never upscales, so small originals
    // are unaffected.
    // 512 exists for DPR-3 phones: a 169px feed card needs 507 device px,
    // which without this rung rounds up to w_640 (44,164 B vs 32,300 B on a
    // representative asset -- 27% wasted). It sits in imageSizes rather than
    // deviceSizes so it stays out of the `sizes`-less 100vw path.
    imageSizes: [256, 384, 512],
    deviceSizes: [640, 750, 1080, 1200],
    remotePatterns: [
      { protocol: 'https', hostname: 'res.cloudinary.com' },
      { protocol: 'https', hostname: '*.supabase.co' },
      { protocol: 'https', hostname: '*.supabase.in' },
      { protocol: 'https', hostname: 'images.unsplash.com' },
    ],
  },
  async redirects() {
    return [];
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
          { key: 'X-DNS-Prefetch-Control', value: 'on' },
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload',
          },
          {
            key: 'Content-Security-Policy',
            value: [
              "default-src 'self'",
              // Microsoft Clarity spans three directives. Hosts below were read
              // out of the live tag source, not documentation:
              //   script-src   www.clarity.ms/tag/<id>  (the bootstrap we load)
              //                scripts.clarity.ms/<ver>/clarity.js (real library)
              //   connect-src  <shard>.clarity.ms/collect (session upload)
              //   img-src      c.clarity.ms/c.gif (ID-sync pixel)
              // The collect shard ROTATES — observed as both n.clarity.ms and
              // t.clarity.ms minutes apart — so these are wildcarded rather
              // than pinned. Clarity shipped in 6977ba7 mirroring
              // GoogleAnalytics.tsx, but GA's domains were already allowlisted
              // here and Clarity's never were, so the tag was injected into the
              // DOM on every public page and then silently refused by CSP —
              // which is why the dashboard recorded zero sessions.
              "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://connect.facebook.net https://www.facebook.com https://www.googletagmanager.com https://www.google-analytics.com https://*.clarity.ms",
              // Phase 2 fix: browser-image-compression spawns an inline blob:
              // worker on /team. Without an explicit worker-src, browsers
              // fall back through child-src to script-src, which doesn't
              // include blob:, and the worker creation gets blocked with a
              // CSP SecurityError. The library then falls back to main-thread
              // compression on iPhone — slow enough that Phase 2 looked
              // broken in production. Allowing 'self' + blob: here is the
              // minimum needed; the worker only ever importScripts our own
              // /browser-image-compression.js (self-hosted, see public/).
              "worker-src 'self' blob:",
              "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
              "font-src 'self' https://fonts.gstatic.com",
              "img-src 'self' data: blob: https://res.cloudinary.com https://*.supabase.co https://*.supabase.in https://images.unsplash.com https://www.facebook.com https://*.google-analytics.com https://maps.googleapis.com https://maps.gstatic.com https://*.clarity.ms",
              // GA4 picks its /g/collect host at RUNTIME and Google changes it
              // without notice. On 2026-11-04 this property stopped using
              // www.google-analytics.com entirely and moved to
              // analytics.google.com + www.google.com/g/collect. connect-src
              // pinned only the host GA had abandoned, so 100% of hits -- the
              // first_visit/session_start beacon included -- were silently
              // refused: GA4 daily users fell 500+ -> ~5 with no deploy, no
              // console noise for a normal visitor, and nothing wrong on the
              // page. Verified 2026-11-07 on live + local: zero requests ever
              // reached www.google-analytics.com.
              // Host list per developers.google.com/tag-platform/security/guides/csp:
              //   *.google-analytics.com    www + every regionN shard (wildcarded:
              //                             the shard set grows, same lesson as Clarity)
              //   analytics.google.com      current primary collect host
              //   www.google.com            the &gaf=1 companion hit
              //   www.googletagmanager.com  tag config fetches
              // Google's full list also has *.g.doubleclick.net (Signals) and
              // *.google.<TLD> (the /ads/ga-audiences remarketing pixel).
              // Both deliberately omitted -- neither affects GA4 reporting, and
              // the TLD one would need every country domain enumerated by hand.
              // If Google Signals or Ads audiences are ever switched on, add
              // https://*.g.doubleclick.net here; stats.g.doubleclick.net is
              // already being attempted and blocked.
              // Verify in a real browser, NEVER by curling HTML (gtag is
              // afterInteractive, injected client-side): a /g/collect request
              // must come back 204.
              "connect-src 'self' https://*.supabase.co https://*.supabase.in https://api.cloudinary.com https://*.google-analytics.com https://analytics.google.com https://www.google.com https://www.googletagmanager.com https://www.facebook.com https://sheets.googleapis.com https://*.clarity.ms",
              // www.facebook.com is here for the Meta Pixel, not for embeds. fbevents
              // 2.9.x delivers events by POSTing a form into a hidden facebook.com
              // iframe, so the transport needs BOTH frame-src and form-action below.
              "frame-src 'self' https://www.google.com https://maps.google.com https://www.facebook.com",
              "media-src 'self' blob:",
              "object-src 'none'",
              "base-uri 'self'",
              // form-action is a deliberate, narrow exception for the Meta Pixel.
              // fbevents picked the hidden-iframe form POST to
              // https://www.facebook.com/tr/ as its transport, and with
              // form-action 'self' every PageView was refused -- img-src and
              // connect-src already allowed www.facebook.com, so the block was
              // purely this directive. Observed 2026-11-07 alongside the GA4
              // outage: fbq('track','PageView') fired, _fbp was set, and zero
              // /tr requests left the page by any transport.
              // Widening form-action means a script-injection could POST to
              // facebook.com; scoped to that one host it leaks nothing a page
              // already carrying the Pixel doesn't send there anyway. Do not
              // widen it further, and never to a wildcard.
              // Not allowlisted: the per-session random event endpoints Meta also
              // attempts (mpc-prod-*.run.app, e5-*.ecs.*.on.aws) -- the hostnames
              // are generated per session, so they cannot be allowlisted, and
              // PageView does not need them.
              "form-action 'self' https://www.facebook.com",
              "frame-ancestors 'none'",
            ].join('; '),
          },
        ],
      },
    ];
  },
};

export default nextConfig;
