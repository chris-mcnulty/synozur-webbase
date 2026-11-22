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

Assess cache sizing together with retained memory observations over several weeks,
not just a single process snapshot. Keep observation history across restarts and
identify each process separately; do not add cumulative cache counters repeatedly
or use host RAM as the deployment's memory limit.

**Why:** The user approved a larger cache only with visibility into whether memory
capacity needs to increase. Process-local caching can multiply across instances.

**How to apply:** Preserve SPE as source, separate process RAM from container usage,
label sampled peaks and gaps honestly, and do not change production sizing without approval.
