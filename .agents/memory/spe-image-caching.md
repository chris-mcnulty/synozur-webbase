---
name: SPE image caching boundaries
description: Cost-reduction cache scope and privacy constraints for public website imagery.
---

Keep SPE as the source of truth and cache public media-library raster images
in application memory, not a new Google service or a new permanent storage layer.

**Why:** The user requested fewer paid SPE reads while preserving the existing
Microsoft storage setup and private customer content.

**How to apply:** Never apply the public-media cache to private customer assets,
chapter audio, or arbitrary SPE item IDs. Re-resolve the media record before
serving cached bytes. Explain that process-local caches clear on restart and
are not shared across instances. Browser caching remains conservative rather
than promising instantaneous revocation of long-lived public CDN entries.
