---
name: Landing-page block release order
description: Why new CMS landing-page block types require a code publish before content import, and how screenshots of the Tribal page can be taken.
---
New landing-page block types (and bundled /images/* photos) must be live in production code before any CMS import or patch that uses them. Production's block schema rejects unknown types and the photos would return 404.
**Why:** CMS content and code ship separately; publishing code never copies CMS records.
**How to apply:** for any release package that uses new block types, the checklist order is: fresh export (backup), code publish, then content import.

Screenshot tool full-page captures do not scroll, so lazy images and framer `whileInView` cards appear blank. For real full-page checks, use Playwright (`@playwright/test` from artifacts/synozur) with executablePath `/repl/tools/bin/chromium` and scroll the page before capturing.

Newer releases refuse such an import early with "This page needs a newer site release", but a production release older than that check only gives a generic error — so never rely on the guard; keep the publish-then-import order.

The same applies to new *settings* on existing block types (e.g. card-grid card style): a release without the setting silently strips the unknown field on import (zod strips unknown keys), so the page saves but loses the setting. The import pre-check now also flags unknown fields/choices on known block types, but only releases that include that check will catch it — publish code first.
