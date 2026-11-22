import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { PublicImageCache, cachedPublicImage, isCacheablePublicImage, publicImageIdentity, publicImageCacheStats } from "./publicImageCache";

const image = (n = 4) => ({ bytes: Buffer.alloc(n), contentType: "image/png" });
test("shared hits, concurrent requests and expiry", async () => {
  let now = 0, calls = 0;
  const c = new PublicImageCache(100, 10, () => now);
  const load = async () => { calls++; return image(); };
  await Promise.all([c.get("a", load), c.get("a", load)]);
  await c.get("a", load);
  assert.equal(calls, 1);
  now = 11;
  await c.get("a", load);
  assert.equal(calls, 2);
  assert.deepEqual(c.snapshot(), {
    hits: 1, misses: 2, coalesced: 1, evictions: 0, expirations: 1,
    failures: 0, rejected: 0, oversized: 0, bytes: 4, budget: 100, entries: 1, pending: 0,
  });
});
test("LRU budget and failed fills", async () => {
  const c = new PublicImageCache(8);
  let calls = 0;
  const load = async () => { calls++; return image(); };
  await c.get("a", load); await c.get("b", load);
  await c.get("a", load); await c.get("c", load);
  await c.get("b", load);
  assert.equal(calls, 4);
  await assert.rejects(c.get("fail", async () => { throw new Error("upstream"); }));
  await c.get("fail", load);
  assert.equal(calls, 5);
  assert.equal(c.snapshot().evictions, 3);
  assert.equal(c.snapshot().failures, 1);
});
test("oversized entries are not retained", async () => {
  const c = new PublicImageCache(2);
  let calls = 0;
  const load = async () => { calls++; return image(); };
  await c.get("a", load); await c.get("a", load);
  assert.equal(calls, 2);
  assert.equal(c.snapshot().oversized, 2);
  assert.equal(c.snapshot().bytes, 0);
});
test("approved cache limits and busy counters", async () => {
  const stats = publicImageCacheStats();
  assert.equal(stats.originals.budget, 1280 * 1024 ** 2);
  assert.equal(stats.variants.budget, 256 * 1024 ** 2);
  const c = new PublicImageCache();
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  const pending = Array.from({ length: 8 }, (_, i) => c.get(String(i), async () => { await wait; return image(); }));
  await assert.rejects(c.get("ninth", async () => image()), /busy/);
  assert.equal(c.snapshot().rejected, 1);
  release();
  await Promise.all(pending);
  assert.equal(c.snapshot().pending, 0);
});
test("only known SPE raster media qualify; replacement identity changes", () => {
  const row = { storageKey: "/objects/test", speFileId: "one", speContainerId: "container", mime: "image/png", byteSize: 100 };
  assert.equal(isCacheablePublicImage(row), true);
  for (const override of [{ mime: "application/pdf" }, { mime: "image/svg+xml" }, { speContainerId: null }, { byteSize: null }, { byteSize: 100_000_000 }]) {
    assert.equal(isCacheablePublicImage({ ...row, ...override }), false);
  }
  assert.notEqual(publicImageIdentity(row), publicImageIdentity({ ...row, speFileId: "two" }));
});
test("original and variants share one download; JPEG OG remains 1200 pixels", async () => {
  const bytes = await sharp({ create: { width: 1600, height: 900, channels: 3, background: "#123456" } }).png().toBuffer();
  let calls = 0;
  const load = async () => { calls++; return new Response(new Uint8Array(bytes)); };
  const responses = await Promise.all([
    cachedPublicImage("fixture", 1200, "jpeg", load),
    cachedPublicImage("fixture", 400, "webp", load),
    cachedPublicImage("fixture", null, "webp", load),
  ]);
  assert.equal(calls, 1);
  assert.equal(responses[0].headers.get("cache-control"), "private, max-age=3600");
  const meta = await sharp(Buffer.from(await responses[0].arrayBuffer())).metadata();
  assert.equal(meta.width, 1200);
  assert.equal(meta.format, "jpeg");
  await cachedPublicImage("fixture", 400, "webp", load);
  assert.equal(calls, 1);
  await cachedPublicImage("replacement", null, "webp", load);
  assert.equal(calls, 2);
});
test("upstream failures and non-images are not cached", async () => {
  await assert.rejects(cachedPublicImage("bad", null, "webp", async () => new Response("oops", { status: 503 })));
  await assert.rejects(cachedPublicImage("bad", null, "webp", async () => new Response("not an image")));
});
