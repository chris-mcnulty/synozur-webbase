import sharp from "sharp";

const MAX_IMAGE_BYTES = 16 * 1024 * 1024;
const TTL_MS = 24 * 60 * 60 * 1000;
type Image = { bytes: Buffer; contentType: string };
type Entry = { image: Image; expires: number };

/** Process-wide, bounded cache shared by visitors, not a persistent storage layer.
 * Only call after resolving a current public media-library record.
 */
export class PublicImageCache {
  private entries = new Map<string, Entry>();
  private pending = new Map<string, Promise<Image>>();
  private used = 0;
  private counters = { hits: 0, misses: 0, coalesced: 0, evictions: 0, expirations: 0, failures: 0, rejected: 0, oversized: 0 };
  snapshot() {
    return { ...this.counters, bytes: this.used, budget: this.budget, entries: this.entries.size, pending: this.pending.size };
  }
  constructor(
    private budget = 128 * 1024 * 1024,
    private ttl = TTL_MS,
    private now = () => Date.now(),
  ) {}

  async get(key: string, load: () => Promise<Image>): Promise<Image> {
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
    if (this.pending.size >= 8) {
      this.counters.rejected++;
      throw new Error("Public image cache is busy; retry shortly");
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
      .finally(() => this.pending.delete(key));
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
      if (size > MAX_IMAGE_BYTES) throw new Error("Image exceeds cache download limit");
      chunks.push(Buffer.from(value));
    }
  } finally {
    await reader.cancel();
  }
  const bytes = Buffer.concat(chunks);
  const metadata = await sharp(bytes, { limitInputPixels: 40_000_000 }).metadata();
  const mime = metadata.format === "jpg" ? "image/jpeg" : `image/${metadata.format}`;
  if (!rasterTypes.has(mime)) throw new Error("Downloaded media is not a supported raster image");
  return { bytes, contentType: mime };
}

export async function cachedPublicImage(
  identity: string, width: number | null, format: "webp" | "jpeg",
  download: () => Promise<Response>,
): Promise<Response> {
  const original = () => originals.get(identity, async () => readImage(await download()));
  const image = width === null ? await original() : await variants.get(
    JSON.stringify([identity, width, format]),
    async () => {
      const input = await original();
      const pipeline = sharp(input.bytes, { limitInputPixels: 40_000_000 })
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
