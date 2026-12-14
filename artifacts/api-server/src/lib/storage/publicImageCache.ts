import sharp from "sharp";

const MAX_IMAGE_BYTES = 16 * 1024 * 1024;
const MAX_INPUT_PIXELS = 40_000_000;
// 7 days: production review (Dec 2026) showed no evictions and ~40% of the
// budget used, so a longer lifetime cuts repeat SPE reads without memory risk.
// Every request still re-resolves the media record, so deleted or replaced
// images never hit stale entries.
export const TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Simultaneous distinct cache fills (SPE downloads + decodes) per cache. */
const DEFAULT_CONCURRENCY = 8;
/** Requests allowed to wait for a fill slot before callers are told to bypass. */
const DEFAULT_MAX_QUEUE = 512;

/**
 * Thrown when an image should not (or cannot right now) go through the
 * in-memory cache: the wait queue is full, the download is larger than the
 * cache will hold, or the image exceeds the decode pixel limit. Callers must
 * serve the image through the uncached streaming path instead of failing.
 */
export class PublicImageCacheBypass extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PublicImageCacheBypass";
  }
}

function isPixelLimitError(error: unknown): boolean {
  return error instanceof Error && /pixel limit/i.test(error.message);
}
type Image = { bytes: Buffer; contentType: string };
type Entry = { image: Image; expires: number };

/** Process-wide, bounded cache shared by visitors, not a persistent storage layer.
 * Only call after resolving a current public media-library record.
 */
export class PublicImageCache {
  private entries = new Map<string, Entry>();
  private pending = new Map<string, Promise<Image>>();
  private waiters: Array<() => void> = [];
  private used = 0;
  private counters = { hits: 0, misses: 0, coalesced: 0, evictions: 0, expirations: 0, failures: 0, rejected: 0, oversized: 0 };
  snapshot() {
    return { ...this.counters, bytes: this.used, budget: this.budget, entries: this.entries.size, pending: this.pending.size, waiting: this.waiters.length };
  }
  constructor(
    private budget = 128 * 1024 * 1024,
    private ttl = TTL_MS,
    private now = () => Date.now(),
    private concurrency = DEFAULT_CONCURRENCY,
    private maxQueue = DEFAULT_MAX_QUEUE,
  ) {}

  async get(key: string, load: () => Promise<Image>): Promise<Image> {
    // Loop: a request that had to wait for a fill slot re-checks the cache
    // and in-flight fills when it wakes, because the same key may have been
    // loaded by another request in the meantime.
    for (;;) {
      const found = this.entries.get(key);
      if (found) {
        this.entries.delete(key);
        if (found.expires > this.now()) {
          this.counters.hits++;
          this.entries.set(key, found);
          return found.image;
        }
        this.used -= found.image.bytes.length;
        this.counters.expirations++;
      }
      const running = this.pending.get(key);
      if (running) { this.counters.coalesced++; return running; }
      // Bound simultaneous distinct cache fills as well as retained bytes.
      // Over the limit, wait in a bounded queue instead of failing; only a
      // full queue sends the caller to the uncached path.
      if (this.pending.size < this.concurrency) break;
      if (this.waiters.length >= this.maxQueue) {
        this.counters.rejected++;
        throw new PublicImageCacheBypass("Public image cache queue is full");
      }
      await new Promise<void>(resolve => this.waiters.push(resolve));
    }
    this.counters.misses++;
    const promise = Promise.resolve().then(load).then(image => {
      if (image.bytes.length <= Math.min(this.budget, MAX_IMAGE_BYTES)) {
        while (this.used + image.bytes.length > this.budget && this.entries.size) {
          const oldest = this.entries.keys().next().value!;
          this.used -= this.entries.get(oldest)!.image.bytes.length;
          this.entries.delete(oldest);
          this.counters.evictions++;
        }
        this.entries.set(key, { image, expires: this.now() + this.ttl });
        this.used += image.bytes.length;
      } else this.counters.oversized++;
      return image;
    }).catch(error => { this.counters.failures++; throw error; })
      .finally(() => {
        this.pending.delete(key);
        // Wake every waiter: each re-checks for a hit, an in-flight fill to
        // join, or a free slot, and re-queues (in order) otherwise.
        const woken = this.waiters;
        this.waiters = [];
        for (const wake of woken) wake();
      });
    this.pending.set(key, promise);
    return promise;
  }
}

const originals = new PublicImageCache(1280 * 1024 * 1024);
const variants = new PublicImageCache(256 * 1024 * 1024);
export function publicImageCacheStats() {
  return { originals: originals.snapshot(), variants: variants.snapshot() };
}
const rasterTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif", "image/tiff"]);

export function isCacheablePublicImage(row: {
  speFileId: string | null; speContainerId: string | null;
  mime: string | null; byteSize: number | null;
}): boolean {
  return Boolean(row.speFileId && row.speContainerId &&
    rasterTypes.has(row.mime?.toLowerCase() ?? "") &&
    row.byteSize && row.byteSize > 0 && row.byteSize <= MAX_IMAGE_BYTES);
}

export function publicImageIdentity(row: {
  storageKey: string; speFileId: string | null; speContainerId: string | null;
  mime: string | null; byteSize: number | null;
}) {
  return JSON.stringify([row.storageKey, row.speContainerId, row.speFileId, row.mime, row.byteSize]);
}

async function readImage(response: Response): Promise<Image> {
  if (!response.ok || !response.body) throw new Error(`Image download failed (${response.status})`);
  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_IMAGE_BYTES) throw new PublicImageCacheBypass("Image exceeds cache download limit");
      chunks.push(Buffer.from(value));
    }
  } finally {
    await reader.cancel();
  }
  const bytes = Buffer.concat(chunks);
  let metadata: sharp.Metadata;
  try {
    metadata = await sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS }).metadata();
  } catch (error) {
    if (isPixelLimitError(error)) throw new PublicImageCacheBypass("Image exceeds cache pixel limit");
    throw error;
  }
  if ((metadata.width ?? 0) * (metadata.height ?? 0) > MAX_INPUT_PIXELS) {
    throw new PublicImageCacheBypass("Image exceeds cache pixel limit");
  }
  const mime = metadata.format === "jpg" ? "image/jpeg" : `image/${metadata.format}`;
  if (!rasterTypes.has(mime)) throw new Error("Downloaded media is not a supported raster image");
  return { bytes, contentType: mime };
}

// Identities already known to bypass the cache (too large / too many pixels),
// so repeat requests skip straight to the uncached path instead of
// downloading the original twice. Bounded; cleared wholesale when full.
const knownBypass = new Set<string>();
const MAX_KNOWN_BYPASS = 2000;

export async function cachedPublicImage(
  identity: string, width: number | null, format: "webp" | "jpeg",
  download: () => Promise<Response>,
): Promise<Response> {
  if (knownBypass.has(identity)) throw new PublicImageCacheBypass("Image is served uncached");
  try {
    return await cachedPublicImageInner(identity, width, format, download);
  } catch (error) {
    const bypass = error instanceof PublicImageCacheBypass ? error
      : isPixelLimitError(error) ? new PublicImageCacheBypass("Image exceeds cache pixel limit") : null;
    if (!bypass) throw error;
    // A full queue is transient; size/pixel limits are a property of the image.
    if (!/queue is full/.test(bypass.message)) {
      if (knownBypass.size >= MAX_KNOWN_BYPASS) knownBypass.clear();
      knownBypass.add(identity);
    }
    throw bypass;
  }
}

async function cachedPublicImageInner(
  identity: string, width: number | null, format: "webp" | "jpeg",
  download: () => Promise<Response>,
): Promise<Response> {
  const original = () => originals.get(identity, async () => readImage(await download()));
  const image = width === null ? await original() : await variants.get(
    JSON.stringify([identity, width, format]),
    async () => {
      const input = await original();
      const pipeline = sharp(input.bytes, { limitInputPixels: MAX_INPUT_PIXELS })
        .rotate().resize({ width, withoutEnlargement: true });
      const bytes = await (format === "jpeg"
        ? pipeline.flatten({ background: "#ffffff" }).jpeg({ quality: 82, mozjpeg: true })
        : pipeline.webp({ quality: 80 })).toBuffer();
      return { bytes, contentType: `image/${format}` };
    },
  );
  // Keep browser lifetime conservative. Shared reuse happens in the server;
  // do not turn arbitrary SPE/private documents into publicly cacheable objects.
  return new Response(new Uint8Array(image.bytes), {
    headers: {
      "Content-Type": image.contentType,
      "Content-Length": String(image.bytes.length),
      "Cache-Control": "private, max-age=3600",
    },
  });
}
