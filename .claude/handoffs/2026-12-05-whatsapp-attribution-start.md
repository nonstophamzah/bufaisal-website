# Handoff — 2026-12-05 — WhatsApp lead source attribution

## State
- `main` at `dd3bca9` (squash of PR #65). Clean tree.
- Vercel deploys `main` automatically.

## Shipped
- **PR #65 `dd3bca9`.** First-touch attribution: `src/lib/attribution.ts`, `src/components/AttributionCapture.tsx`, a `Ref: <CODE>` line in `buildWhatsAppUrl(item, ref?)`, the `/api/track-click` touch log, and migration `025_whatsapp-click-sources.sql`. Full convention in CLAUDE.md → Conventions → "WhatsApp lead source attribution".
- **Meta Ads Manager (outside the repo).** Ad `WEB-RE-SEP-20-26-1` had no URL parameters. It now has `utm_source=facebook&utm_medium=paid&utm_campaign={{campaign.name}}&utm_content={{ad.name}}`. The other three Website retargeting ads already had `utm_source=facebook&utm_medium=paid&utm_campaign={{campaign.name}}` and were left unchanged.

## Pending (Hamzah)
1. **Run migration 025** in the Supabase SQL editor. Until then, clicks count as before and only the per-click source log is skipped.
2. **Add a respond.io workflow** that captures `Ref: ([A-Z-]+)` from the first message into a "Lead source" contact field.
3. **Verify in production:** after landing on `/?utm_source=facebook&utm_medium=paid`, the `bf_src` cookie holds `FB-AD`, and the Negotiate message ends with `Ref: FB-AD`.

## Context
- The work came from a Meta / respond.io audit (Oct 1 – Dec 4).
- Meta ad traffic converts at 4.2% on site, against a 7.4% average.
- 9,219 chats came from Meta ads; the median wait for a human reply is about 2 h.
- No sales are tracked anywhere. The next step is a "Bought" tag with amount in respond.io, plus a "where did you hear about us" field in the new POS.

## Gotchas
- **SSR `href`s carry no ref.** The cookie can't be read server-side, so the `/item/[id]` sticky `<a>` swaps its `href` in `onClick`.
- **Not covered:** Click-to-WhatsApp ad chats (they never touch the site), and the generic Footer / WhatsAppFloat / contact links.
- **Pre-existing test failures, not regressions:** 4 in total — 3 in `gemini.test.ts` and the stale `constants.test.ts` "has 8 categories" assertion.
