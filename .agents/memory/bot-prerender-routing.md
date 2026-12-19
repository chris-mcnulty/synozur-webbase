---
name: Bot prerender routing (dev vs prod)
description: Distinguishing Vite, deployed web edge and API fallback behavior for public routes.
---

# Bot prerendering: which paths render where

Do not infer deployed route ownership from old static-hosting reports. Recheck the artifact path lists and compare actual public GETs with both built servers; Vite alone does not prove production routing. The buyer funnel is an exception to the old bot-only rules.

**Why:** Live Home and Contact returned UA-dependent HTML consistent with the Node edge, even though earlier platform behavior appeared static-only. API-owned paths had a separate fallback. A successful renderer endpoint test did not mean a visitor or an unknown HTTP client received that content.

**How to apply:** For public navigation changes test the built web and API processes from the workspace root against disposable data, using both navigation headers and raw HTTP. Keep social previews separate and verify the SPA still boots.

**Hub-listing gap (durable rule):** `agentRenderer`'s slug-less `switch` in
`renderMainContent` must have a list builder for **every** DB-backed hub/listing
route. Any hub missing a `case` falls through to the generic fallback body
(`og.title` + `og.description` only), so bots see a near-empty page even though
the individual detail pages render fine.
**Why:** after the July 2026 Wix→new-site cutover, a competitor-intel diff crawler
(Orbit) read the hollow `/case-studies` and `/solutions` hubs as "AI content /
case studies / methodologies removed" and reported a strategic pivot. The content
was never gone — only the hub prerenders were empty. (Two causes stacked: a
domain migration makes diff crawlers report the wholesale URL/template change as a
pivot regardless — that self-corrects on re-crawl — plus the real hollow-hub bug.)
**How to apply:** when adding a new listing route, add both its slug-less hub
builder AND keep its visibility filters identical to `routes/seo.ts`
`collectEntries()` so hub content matches the sitemap. Verify in dev via
`/api/seo/page?path=/<hub>`. List builders intentionally cap rows (insights 50,
others 100) — a bounded bot payload is accepted and not required to match the
uncapped sitemap exactly.

**Detail-route parity (durable rule):** the slug-ful detail `switch` has the same
obligation as the hub switch — every DB-backed detail route needs a `case`, and
its visibility filters must match `routes/seo.ts` **including type
discriminators**, not just `active`/`deletedAt`/publish-window. Collateral is the
trap: `/library/:slug` and `/webinars/:slug` are the *same* table keyed by slug,
so the detail renderer must re-apply the per-route type filter (webinars →
`type='webinar'`; library → exclude `LIBRARY_EXCLUDED_TYPES`). Filtering by slug
alone lets a bot fetch a full body on a route the hub/sitemap intentionally omit.

**`/events` is api-server-owned now:** `/events` was added to the api-server
`artifact.toml` paths (was previously synozur-owned → bots got the SPA homepage
shell on `/events/:slug`). Event-detail URLs are also emitted in the sitemap now
(all events are public — no `active`/`deletedAt`, `status` defaults `UPCOMING`).
