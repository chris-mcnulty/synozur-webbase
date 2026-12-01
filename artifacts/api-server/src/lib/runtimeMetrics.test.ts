import { test } from "node:test";
import assert from "node:assert/strict";
import { counterDelta, memoryNumber, evaluateRuntimeStatus, nextHighStreak, type RuntimeSample } from "./runtimeMetrics";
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

const GiB = 1024 ** 3;
const now = new Date("2026-12-01T12:00:00Z");
const ok = { lastSuccessAt: now, lastFailureAt: null, consecutiveFailures: 0 };
const at = (minAgo: number, pct: number | null, instance = "aaaaaaaa-1", limit: number | null = GiB): RuntimeSample => ({
  instance, sampledAt: new Date(now.getTime() - minAgo * 60_000),
  container: pct == null ? null : (pct / 100) * GiB, limit,
});
const kinds = (s: ReturnType<typeof evaluateRuntimeStatus>) => s.alerts.map(a => `${a.kind}:${a.severity}`);

test("no samples is a warning, never healthy zero usage", () => {
  const s = evaluateRuntimeStatus([], now, ok);
  assert.equal(s.level, "warning");
  assert.deepEqual(kinds(s), ["no_samples:warning"]);
});
test("a single high sample does not alert; three consecutive do", () => {
  assert.equal(evaluateRuntimeStatus([at(10, 40), at(5, 40), at(0, 97)], now, ok).level, "ok");
  const s = evaluateRuntimeStatus([at(10, 90), at(5, 92), at(0, 97)], now, ok);
  assert.deepEqual(kinds(s), ["sustained_pressure:warning"]);
  assert.equal(evaluateRuntimeStatus([at(10, 96), at(5, 97), at(0, 99)], now, ok).level, "critical");
});
test("pressure across a sampling gap is not treated as consecutive", () => {
  const s = evaluateRuntimeStatus([at(40, 90), at(35, 90), at(5, 90), at(0, 90)], now, ok);
  assert.deepEqual(kinds(s), ["sampling_gap:info"]);
  assert.equal(s.level, "ok");
});
test("pressure is per process, not summed across instances", () => {
  const s = evaluateRuntimeStatus([at(10, 90, "a"), at(5, 50, "b"), at(5, 90, "a"), at(0, 50, "b"), at(0, 50, "a")], now, ok);
  assert.equal(s.level, "ok");
});
test("stale and stopped sampling are flagged", () => {
  assert.deepEqual(kinds(evaluateRuntimeStatus([at(20, 10)], now, ok)), ["stale_samples:warning"]);
  assert.deepEqual(kinds(evaluateRuntimeStatus([at(90, 10)], now, ok)), ["stale_samples:critical"]);
});
test("unknown container limit reports unknown, not healthy", () => {
  const s = evaluateRuntimeStatus([at(5, null, "a", null), at(0, null, "a", null)], now, ok);
  assert.equal(s.level, "unknown");
  assert.deepEqual(kinds(s), ["limit_unknown:info"]);
});
test("restart after high memory is a warning; a normal restart is info", () => {
  const oom = evaluateRuntimeStatus([at(20, 96, "old"), at(5, 30, "new"), at(0, 30, "new")], now, ok);
  assert.deepEqual(kinds(oom), ["restart:warning"]);
  const normal = evaluateRuntimeStatus([at(20, 30, "old"), at(5, 30, "new"), at(0, 30, "new")], now, ok);
  assert.deepEqual(kinds(normal), ["restart:info"]);
  assert.equal(normal.level, "ok");
});
test("repeated write failures in the serving process warn", () => {
  const s = evaluateRuntimeStatus([at(0, 30)], now, { lastSuccessAt: null, lastFailureAt: now, consecutiveFailures: 3 });
  assert.deepEqual(kinds(s), ["sampler_failing:warning"]);
});
test("high readings with a missed interval between each are not sustained", () => {
  const s = evaluateRuntimeStatus([at(20, 96), at(10, 96), at(0, 96)], now, ok);
  assert.deepEqual(kinds(s), ["sampling_gap:info", "sampling_gap:info"]);
  assert.equal(s.level, "ok");
});
test("server-log streak restarts after a write outage or delayed tick", () => {
  const t = (min: number) => new Date(now.getTime() + min * 60_000);
  let streak = nextHighStreak(0, null, t(0), 90);
  streak = nextHighStreak(streak, t(0), t(5), 90);
  assert.equal(streak, 2);
  // Writes failed for 30 minutes; the next successful high reading starts over.
  streak = nextHighStreak(streak, t(5), t(35), 90);
  assert.equal(streak, 1);
  streak = nextHighStreak(streak, t(35), t(40.5), 90);
  streak = nextHighStreak(streak, t(40.5), t(45), 90);
  assert.equal(streak, 3);
  assert.equal(nextHighStreak(streak, t(45), t(50), 50), 0);
  assert.equal(nextHighStreak(2, t(45), t(50), null), 0);
});
