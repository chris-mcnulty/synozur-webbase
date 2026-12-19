# Tribal Nations & First Nations page redesign — report

Development preview only. Nothing was published and no production CMS record was changed.

## Page structure (dev `/tribal-first-nations`)

| # | Section | Block type | Visual treatment |
|---|---------|-----------|------------------|
| 1 | Hero — "Build trusted AI capability. Governed by your Nation." + both existing buttons | `splitHero` | Dark text panel left, city-conversation photo right (below the headline on mobile) |
| 2 | "Access to AI is only the beginning." (Nation-defined priorities) | `richText` | Open light text |
| 3 | "Your Nation defines the boundaries." | `governanceDiagram` | Lavender section, HTML/CSS diagram |
| 4 | "One system. Capability built within your Nation." | `mediaText` (dark) | Computer-lab photo |
| 5 | "Five roles that support local capability" | `rolesEcosystem` | Full-width network diagram; centre + connected list on mobile |
| 6 | North Star Method™ journey ASSESS → DEFINE → DELIVER → OUTCOMES | `methodJourney` (dark) | Four stages + "governance applies at every stage" line |
| — | Four offers + "Discuss your starting point" | `cardGrid` + `cta` (unchanged) | |
| — | Divider | `imageDivider` | Sandstone canyon, decorative |
| 7 | "What we can measure together" | `mediaText` (tint) | Tablet-conversation photo |
| 8 | Sovereignty resource + six FAQs | `cardGrid` + `faq` (unchanged) | |
| 9 | "Start with your priorities." | `cta` + new optional `backgroundImage` | Night-sky image under a dark scrim |

## Asset map

| Asset | Status | Where / why |
|-------|--------|-------------|
| iStock-2231400280 (city conversation) | Used | Hero. Focal point 66 % / 45 % keeps both people visible. Alt describes only what is visible. |
| iStock-1396729720 (computer lab) | Used | Capability section. Crop keeps the helper and the learning setting. |
| iStock-2156421134 (tablet conversation) | Used | Beside "What we can measure together", as the user decided. Alt text is neutral ("Two people in conversation at a table, one holding a tablet."). No clinical or healthcare copy was added; a test blocks clinical words on the page. |
| AdobeStock_574544119 (sandstone canyon) | Used | One decorative divider (empty alt). Its native panoramic ratio needs little cropping. |
| AdobeStock_602859194 (desert butte) | Omitted | Only one landscape was wanted. The butte is a recognisable landmark and a 3:2 frame that would need a heavy crop. |
| iStock-1298002320 (payment card) | Omitted | Reads as a consumer payment photo (user decision). |
| sky-galaxy-web.jpg | Used | Subtle background for the closing invitation (Synozur branding). |
| Governance / Five Roles SVG + PNG | Reference only | Rebuilt as responsive HTML/CSS with editable text. The slide images are not shipped. |

Photos are bundled under `artifacts/synozur/public/images/tribal/` as AVIF, WebP and JPEG at 640–2560 px widths (about 4.1 MB in total for every variant). They are not stored in the media library or Google storage. The originals in `attached_assets/` are unchanged and are never sent to browsers. The hero loads eagerly with high fetch priority, and every other photo is lazy-loaded. On a 375 px phone the first request is a single 19 KB AVIF of the hero.

## Material wording changes

- **Roles:** the role descriptions now use the approved diagram text (for example, "Connects work to community-defined priorities.") instead of the longer card sentences. A centre label, "Nation Priorities", and the caption "Illustrative contribution roles—not prescribed job titles or a required staffing structure." were added.
- **Governance:** "Your Nation defines the boundaries." moved from a sub-heading inside the measurement text to its own section heading. Its paragraph is now the diagram intro. The diagram labels and caption come from the supplied diagram.
- **Measurement:** the heading "Measure what matters to your Nation." became "What we can measure together", as the brief requires. The body text and the "not promises" line are unchanged.
- **New short labels:**
  - Section eyebrows: "Your Nation decides", "Capability stays in the community", "Capability grows through shared contribution" and "Technology serves your priorities".
  - Method line: "Your Nation's governance applies at every stage."
  - Centre description: "The shared center every role connects to".
- **Hero:** the two hero buttons now sit inside the hero instead of in a separate band with no heading. Their labels and destinations are unchanged.
- All other copy, offers, FAQs, links and SEO fields are unchanged. No statistics, testimonials or new claims were added.

## CMS / admin

There are six new landing-page block types, plus an optional background photo for CTA blocks:

- split hero
- media + text
- governance diagram
- roles ecosystem
- method journey
- image divider

In Admin → Site Config → Landing Pages, editors can do the following with these blocks:

- Add, edit and reorder them.
- Edit every diagram label, which is a field rather than hard-coded text.
- Pick or enter images, with alt text and focal points.
- Open a live **Preview** that renders the public component.
- See inline warnings and a validation check before saving. The server validates the same rules.

## Crawlers / search

- Bot prerender (`/api/seo/page`) now renders the full text of every block on a landing page, with a single `<h1>`. Diagrams are rendered as lists with their captions.
- The Ask Synozur editorial index uses the same text extractor.
- Collateral sync and the SEO routes do not read the blocks, so they did not need changes.

## Verification

- **Widths 375, 390, 414, 640, 720 (200 % zoom on a 1440 screen), 768, 1280, 1440 and 1920:** no horizontal overflow. Every photo loaded after scrolling, and the hero was the only image requested at first load.
- **Automated accessibility checks (axe, WCAG 2 A/AA) with reduced motion:**
  - Light theme: no issues.
  - Dark theme: one issue in the existing resource card's "Open" label, which was not changed by this work.
- **Keyboard:** the tab order reaches the header, both hero buttons, the offers button, the resource card, the closing button and the footer, with visible focus rings.
- **Reduced motion:** the new blocks use no animation.
- **Typechecks:** `typecheck:ci` passes, covering all libraries, the API server, Synozur and Galaxy.
- **Tests:**
  - landing-pages schema: 23/23
  - Tribal landing page: 9/9
  - prepare-tribal-import: 3/3
  - test:bots: 107/107
  - test:og-static-pages: 25/25
  - page-readability (Playwright): 9/9
  - social-bot-renderer: 18/18
  - traffic-bot: 71/71
  - proof-links: 1/1

## Production path (not executed)

Follow `tribal-production-checklist.html`:

1. Take a fresh export of the production page.
2. **Publish the code first**, so production has the new block types and the `/images/tribal/*` photos.
3. Update the booking.
4. Build the import with `prepare-tribal-import.mjs` from the fresh export, then update the existing page.
5. Verify.

`tribal-production-change-manifest.json` lists the required block types and images, and the block order. `tribal-first-nations.production-reviewed-import.json` shows the expected merged result for reference only.

## Open issues

- The existing resource-card "Open" label fails contrast in dark mode. This applies to every landing page and is outside this task.
- The admin editor is behind sign-in, so it was checked by typecheck and code review only. No signed-in browser run was done.
- The existing page has a light CTA block with no heading, which leaves generous empty space around the "Discuss your starting point" button. It was kept as approved content.
