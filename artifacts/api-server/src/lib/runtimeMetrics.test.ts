import { test } from "node:test";
import assert from "node:assert/strict";
import { counterDelta, memoryNumber } from "./runtimeMetrics";
import { PublicImageCache } from "./storage/publicImageCache";

test("unknown/unlimited cgroup memory is never a fake capacity", () => {
  assert.equal(memoryNumber("max\n"), null);
  assert.equal(memoryNumber("9223372036854771712"), null);
  assert.equal(memoryNumber(""), null);
  assert.equal(memoryNumber("-1"), null);
  assert.equal(memoryNumber("4294967296\n"), 4294967296);
});
test("interval counters avoid counting cumulative totals repeatedly", async () => {
  const originals = new PublicImageCache(), variants = new PublicImageCache();
  const stats = () => ({ originals: originals.snapshot(), variants: variants.snapshot() });
  const load = async () => ({ bytes: Buffer.alloc(1), contentType: "image/png" });
  await originals.get("a", load);
  const first = stats();
  assert.equal(counterDelta(first).misses, 1);
  await originals.get("a", load);
  await variants.get("a", load);
  assert.equal(counterDelta(stats(), first).misses, 1);
  assert.equal(counterDelta(stats(), first).hits, 1);
  assert.equal(counterDelta(stats(), stats()).hits, 0);
});
