---
name: Media picker names, tags and thumbnail fallback
description: Where media titles/tags live, which admin page is the real Media Library, and the public-image-cache bypass rule.
---

- The media "title" is `alt_text` (no separate title column); tags are `media.tags text[]`. Placeholder detection
  (`Image: …`, stock/camera ids, file name == title) is shared by the picker and the Asset Library page.
- `/insights/media` and `/media` redirect to `/library/assets`; the insights `media.tsx` page is unreachable — make
  Media Library changes in `library/assets.tsx`.
- Public image cache never 500s for load: over-concurrency waits in a bounded queue; queue-full, >16MB or >40M-pixel
  images throw a bypass error and the storage route streams them uncached.

**Why:** prod picker showed broken tiles from "cache is busy" 500s and pixel-limit errors.
**How to apply:** any new cache limit must route to the uncached path, never a 5xx.

Prod follow-up: run `backfill:media-document-names --dry-run` then for real against the prod DB (dev had 0 candidates).

## Library and picker consistency

An existing file must remain searchable and selectable in page-field pickers
after it is named in the Asset Library, regardless of how long ago it was
uploaded. Do not require another upload or change its public URL to expose it.

**Why:** the owner reported newly titled Empire State Building photos as missing;
the library included older uploads while the picker excluded that collection.

**How to apply:** preserve one user-visible library across older and newer uploads.
Keep category restrictions visible, and treat an omitted collection separately
from deleted file bytes or a missing saved title.
