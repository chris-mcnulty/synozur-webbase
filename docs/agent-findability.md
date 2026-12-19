# Synozur agent findability — preview handback, 19 December 2026

**Not published.** Production checks were public GETs. No live enquiry, appointment, CMS edit, production migration or notification was requested. The public pages and draft creation are ready for review. **Do not release the draft operation without the Turnstile check below.**

## #10 · B049 — initial HTML and paths

Home B `/` and `/contact` use the web server; `/sprint`, `/book`, `/fit` and `/proof` use the API fallback. Both production paths splice only allowlisted public summaries into the built root and retain assets, browser mounting, metadata and verification tags. Vite requests the same summaries for preview. The existing social-preview branch remains separate; `Vary: User-Agent` and uncached normal documents avoid cross-serving the variants. The original shell remains an emergency fallback on renderer failure. This is not full React SSR: calendars, forms and dynamic controls still require JS. Public settings override Home defaults; per-visitor tests apply after mounting. No new global menu or Resources redirect.

### Before vs after

28 live GETs to `https://www.synozur.com`, repeated on the two local built services. All returned **200 text/html; charset=utf-8, zero redirects**. Browser = navigation headers (`Mozilla/5.0 Chrome/130`, `Sec-Fetch-Mode: navigate`); other requests used curl without that header. HubSpot/1 and NovelReader were synthetic labels, not real engine runs. Shell = empty React root, generic “Transform Your Business…” title, no canonical, H1 or body links; not a challenge. Summary = matching canonical, contact anchor but no booking anchor.

|Path|Browser, HubSpot/1, NovelReader|curl/8, python-requests/2|GPTBot, Googlebot|Built H1 for every client; both links present|
|---|---|---|---|---|
|/|Shell|Summary|Summary: The Synozur Alliance|Become AI-first — before disruption decides for you.|
|/sprint|Shell|Shell|Thin title/description|The problem isn't how fast you're moving. It's that your leadership team isn't aligned on what matters most.|
|/book|Shell|Shell|Thin title/description|Schedule the conversation.|
|/contact|Shell|Thin title/description|Thin title/description|Start the conversation.|

Initial titles (Home, Sprint, Book, Contact): “AI-First Operating Model for CEOs & Boards | Synozur Alliance”, “The AI & North Star Sprint — The Synozur Alliance”, “Book the Conversation — The Synozur Alliance”, “Contact | The Synozur Alliance”. Each has one self-canonical, description and OG set, with no `noindex`. See [request evidence](buyer-requests.txt) for each heading, link pair, title, canonical and body length. Comparisons are of content availability, not rankings; production and fixtures have different editorial inventories. No original HubSpot prompts, engines/model versions, locale, run settings or per-query results were supplied. No score prediction.

## #11 · B050 — final copy and manual editorial release

Sprint displays the following before its final CTA. Service and FAQPage use the same text; Home links to engagement/deliverables and Fit to audience/adoption. Context: Home’s audience and `/fit` readiness → 1; `/solutions/ai-strategy-and-design` and `/solutions/strategic-roadmaps` → 2–3; `/solutions/microsoft-365-optimization` → 4; `/solutions/employee-strategies` and transformation methodology → 5; booking and contact → 6. Existing solutions, proof, Clients and Polaris remain separate.

1. **Who does Synozur help?** We work with CEOs, boards, and leadership teams navigating significant business change. Whether you’re leading a growing company, a founder-led business, or a private equity-backed organization, we help you align your people, strategy, and technology around what matters most.

2. **What is the AI & North Star Sprint?** It’s a focused, 4–6 week engagement that helps your leadership team get clear on where you’re going and how to get there. Using our North Star Method, we assess where you are today, define your priorities, design an AI-ready operating model, and build a practical path toward measurable results.

3. **What will we walk away with?** You’ll have a shared vision for the future, an actionable AI roadmap, and a clearer understanding of what needs to change. We’ll also develop a working prototype or executive-ready model, establish leadership priorities, and define how you’ll measure progress.

4. **Can Synozur help us get more value from Microsoft 365 and Copilot?** Absolutely. We bring deep Microsoft expertise while looking at your broader business and technology environment. We help you connect Microsoft 365, Copilot, and other AI investments to real business priorities, moving beyond disconnected experiments toward coordinated, secure, and productive ways of working.

5. **How do you make sure AI transformation delivers lasting results?** Technology alone doesn’t create transformation. We help you establish the right governance, engage your people, and build new ways of working into everyday operations. By connecting adoption to measurable business outcomes, you can see what’s working, adjust what’s not, and sustain progress over time.

6. **How do we get started?** Let’s start with a conversation. [Book a conversation](/book) to explore your priorities, challenges, and opportunities. We’ll help you determine whether the AI & North Star Sprint is the right next step. You can also [contact us](/contact) directly.

[Separate ready-to-enter FAQ sheet](enquiry-faq-draft.md) includes the published duplicate check, category/slug, order, exact HTML, links and two in-place revision recommendations. No seed or CMS import is necessary for Sprint.

## #12 · B051 — draft only

Guide `/llms.txt`; public OpenAPI 3.1 `/api/enquiries/openapi.json` (also HTML `service-desc`); one operation `POST /api/enquiries/drafts`. This uses a normal linked API description, not a claimed universal discovery path. `/book` remains human Microsoft Bookings (native or embed per existing settings), `/contact` the human contact form. No automated booking, direct submission action, agent card or internal spec disclosure.

Synthetic request (illustration, not a live command). First obtain the person’s explicit permission to share these details. The permission header is an attestation, not proof of identity. Generate a fresh random UUID per enquiry. Retry only identical drafts with that same key within 30 minutes.

```http
POST /api/enquiries/drafts HTTP/1.1
Content-Type: application/json
User-Permission: granted
Idempotency-Key: 9b7593be-b8ab-440a-a16d-0ccbd44beeb0

{"name":"Sample Person","company":"Example","email":"test@example.test","inquiryType":"consulting","message":"Please discuss governance."}
```

```json
{"status":"draft","expiresAt":"2026-12-19T18:30:00.000Z","reviewUrl":"https://example.test/[private-link-redacted]"}
```

201 is not a receipt. The time above illustrates creation at 18:00 UTC. Give the link only to the person; do not open, log, index, shorten, or wrap it in a tracking URL. Anyone with it can read/edit the draft. Open as a top-level page, not inside a frame. The fragment is removed before third-party script loading; refresh requires reopening the original link and edits are not autosaved. A GET cannot submit. Review uses private no-store, no-referrer, noindex, no SPA pixels and no cookies for private requests. The person can edit all five fields, explicitly confirm, complete Turnstile and press Send. Marketing defaults off.

All fields required: name/company 2–200 characters, valid email up to 320, type `general`, `software-support`, `consulting` or `partnership`, message 10–4970 to reserve space for contact routing. 32 KiB JSON. Errors: 400 validation, 403 permission, 409 conflicting/consumed key, 413 size, 415 content type, 429 limit (10-minute windows; 20 creates, 20 reads, 5 send attempts per IP plus aggregate caps), 503 unavailable. Private invalid/expired/used links return 410. A valid review requires the original origin, blank honeypot, checked confirmation and Turnstile action, hostname and draft-bound challenge. No draft data is forwarded before confirmation. The shared contact path then uses existing webhook, persistence, email and HubSpot logic. Receipt means contact stored, not downstream delivery. The atomic claim erases draft content **before** external effects, prioritizing at-most-once processing over retries. Failure after claim may leave an unknown outcome; check before retrying, never automatically replay. No guarantee of exactly-once downstream delivery.

## Verification

- `pnpm run typecheck:ci` passed. Built Synozur and API; `node --test scripts/buyer-html.mjs` passed 7/7, covering six paths, repeated browser navigation, generic clients, Googlebot, GPTBot, Bingbot, ClaudeBot, LinkedIn previews, discovery, schema/answer equivalence and `/resources` returning 200. The public OpenAPI document passed Scalar validation with zero errors.
- 150/150 isolated tests passed: traffic, agent/social rendering, related posts, static OG parity, contact attribution, sitemap and enquiry lifecycle. Two simultaneous verified sends yielded one simulated delivery, one 410; retries, changed payload, unknown fields, permission, oversized input, encryption, headers, spam, cross-origin reads, expiry/purge, rate limits, missing configuration and ambiguous delivery failure covered. Read-only proof-link suite passed against populated development data (an empty disposable DB lacks the case studies). Preview returned 201 and reopened the five synthetic values; no Send. Integration tests replaced verification and delivery, not public production endpoints.
- Reproduction: use an empty throwaway PostgreSQL cluster on loopback port 55324, user `fixture`, database `postgres`, with the repository Drizzle schema applied **only there**. Use an isolated environment without integration credentials, `EMAIL_DISABLED=1`, an ephemeral session secret and `DATABASE_URL=postgresql://fixture@127.0.0.1:55324/postgres`. From `artifacts/api-server` run `node --experimental-test-module-mocks --import tsx --test --test-force-exit src/lib/{traffic,ogResolver.staticPages,agentRenderer.relatedPosts}.test.ts src/middlewares/{socialBotRenderer,agentBotRenderer}.test.ts src/routes/{forms.hutk,seo.sitemap,enquiries}.test.ts` in bash. The draft test clears only the disposable fixture table. Build both packages with their configured ports and base paths. From root run the built API `artifacts/api-server/dist/index.mjs` on 8181 and web `artifacts/synozur/server.mjs` on 21231 with `API_PORT=8181`, both in production mode against the fixture. Run the buyer HTML test above. No live integration calls needed.
- Browser: React mounted Home, Sprint, Fit, Book, Contact and Proof. At **375, 390, 414, 768, 1280 and 1440 px**, light and dark, all six pages had no document overflow or out-of-viewport elements. Followed the Home answer link, Fit and scheduling journey; the mocked unavailable calendar offered contact. Verified the six answers and keyboard navigation to the calendar and case-material section. Rechecked direct `/sprint#engagement` and `/book#calendar` after adding post-mount focus restoration: both landed below the fixed header with focus on the target. Review mock: editable fields, unchecked consent, disabled Send without verification, cleared hash, no tracking requests, 410 and timed expiry states. The test browser skipped the original enquiry-type select. Replaced it with four labelled native radios in a fieldset; checked the rendered control contract and simulated a change from consulting to partnership. Final radio keyboard interaction was not independently rerun. Review mobile layout checked in light mode; private page follows OS color scheme. No-JS evidence is raw response HTML, not an interactive browser with scripting switched off. The initial page is intentionally a summary, not every mounted section. Existing public-page tracking and font scripts could still load in browser checks; private review did not load those scripts. The booking request and private data were simulated.
- Production-mode synthetic draft: two identical creates returned the same 201 result, open returned 200, missing-verifier send returned 503, matching contact rows remained zero. The private token, key and sample name, email and message were absent from captured API logs. The public and generated-source contract definitions matched.

## Limitations and release gates

- **Send is gated:** preview lacks an active Turnstile pair. No real challenge, email, CRM delivery, webhook or booking was tested. The review UI remains editable but refuses Send without configured verification. Do not enable public handoff until validated with the existing provider’s approved test configuration and isolated delivery. No new provider, permissions or spend assumed.
- Production routing, cache behavior and editorial overrides still require post-release confirmation. The combined application depends on the web server being invoked for `/` and `/contact`, not a static-only host. No conditional delivery or visibility score is guaranteed.
- Environment observations: the disposable Drizzle-created fixture triggered a pre-existing startup warning about the already-present `oauth_consents` primary key; the API continued and both servers passed the route checks. Preview startup migrations completed normally. A cancelled image stream stopped preview once; restart restored service. Preview startup also runs the existing HubSpot bootstrap independently of enquiries; the last preview restart isolated that worker, without changing the release code. The unrelated pre-existing `test:ui-e2e` run timed out waiting for `main .prose` on two `/readability-fixture` and `/start/readability-fixture` cases. This is not a passing full-site E2E claim.

## Release order — only after explicit approval

1. **Configuration:** verify the canonical HTTPS `SITE_URL`, stable existing `SESSION_SECRET` on every instance, `VITE_TURNSTILE_SITE_KEY` available to the frontend build and API runtime, `TURNSTILE_SECRET_KEY` server-only, allowed site hostname and existing contact recipients, HubSpot, webhook and Microsoft Bookings settings. Do not paste credentials into tests or handback. Keep body/response logging off and exclude private review from proxy analytics and caching. Ensure the edge normalizes forwarding headers. Confirm expiry housekeeping is running.
2. **Temporary schema:** review `lib/db/src/schema/enquiryDrafts.ts` and the additive development schema diff for `enquiry_drafts`, unique token hash and expiry index via the existing schema-release process. Verify the table in the merged development environment first. No copying draft data or production SQL scripts. Draft ciphertext uses an opaque link-derived key, with a random per-creation salt; no URL stored. Expiry enforced by database time even after sleep. Sweep on startup, every minute while running and on draft POSTs; physical cleanup can lag until wake if scaled to zero. Rate buckets expire at ten minutes. Consumed rows retain only an opaque retry marker until the original deadline. Normal sent contacts follow existing retention.
3. **Code:** release API and web together, with the generated contract outputs and shared public pages module. Keep path ownership above; verify `server.mjs` and API fallback both see the same built index. No separate redirect or navigation edits. Test the private link in a top-level tab with simulations only. Confirm real outbound logs are not receiving test data.
4. **CMS:** Sprint is code-backed. Only after separate editorial approval, use the FAQ sheet, preserving existing slugs and supporting material. Preview category pages and FAQ JSON-LD, compare published text and ensure no duplicate entries before enabling. No automatic seed.
5. **Smoke:** repeat read-only navigation, curl without Sec-Fetch-Mode, unfamiliar agents, Googlebot/GPTBot and LinkedIn across the buyer routes. Check 200 HTML, no redirect, one H1/canonical, body anchors, no accidental noindex, route-specific image/title, 6 matching Q&As, JS mount, hash targets, menu/video, `/resources`, `/llms.txt` and public OpenAPI. Verify no private link is in sitemap, guide or telemetry. Do not send a live form or create an appointment.

**Rollback:** stop draft creation and remove guide links together; allow active links up to 30 minutes to drain with the cleanup process running (or revoke immediately if privacy requires). Verify expiry and purge before withdrawing the API. Restore the previous web/API builds together, invalidate public HTML variants and repeat smoke checks. Revert only the manual FAQ edits via their saved revisions; leave unrelated CMS, contacts, subscriptions and proof untouched. Keep the additive empty table until a separately reviewed schema cleanup. Never restore consumed drafts or retry ambiguous deliveries.
