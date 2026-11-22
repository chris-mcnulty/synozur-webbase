import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { publicImageCacheStats } from "./storage/publicImageCache";
import { logger } from "./logger";

const instance = randomUUID(); // New identity per process; counters never span restarts.
const INTERVAL = 5 * 60 * 1000;
type Stats = ReturnType<typeof publicImageCacheStats>;
const counterKeys = ["hits", "misses", "coalesced", "evictions", "expirations", "failures", "rejected", "oversized"] as const;

export function counterDelta(current: Stats, previous?: Stats) {
  return Object.fromEntries(counterKeys.map(key => [key,
    current.originals[key] + current.variants[key] -
    (previous ? previous.originals[key] + previous.variants[key] : 0),
  ]));
}

export function memoryNumber(text: string): number | null {
  const n = Number(text.trim());
  // cgroup v1 represents unlimited with a huge sentinel. Do not invent a limit.
  return text.trim() !== "" && Number.isSafeInteger(n) && n > 0 ? n : null;
}

async function containerMemory() {
  for (const [usage, limit] of [
    ["/sys/fs/cgroup/memory.current", "/sys/fs/cgroup/memory.max"],
    ["/sys/fs/cgroup/memory/memory.usage_in_bytes", "/sys/fs/cgroup/memory/memory.limit_in_bytes"],
  ]) {
    try {
      const values = await Promise.all([readFile(usage, "utf8"), readFile(limit, "utf8")]);
      return { container: memoryNumber(values[0]), limit: memoryNumber(values[1]) };
    } catch { /* Other cgroup version or restricted runtime; never use host RAM as quota. */ }
  }
  return { container: null, limit: null };
}

export async function initializeRuntimeMetrics() {
  await db.execute(sql`CREATE TABLE IF NOT EXISTS runtime_samples (
    instance text NOT NULL, sampled_at timestamptz NOT NULL, metrics jsonb NOT NULL,
    PRIMARY KEY (instance, sampled_at)
  )`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS runtime_samples_time_idx ON runtime_samples(sampled_at)`);
}

export function startRuntimeMetrics() {
  let previous: Stats | undefined;
  let busy = false, initialized = false, stopped = false, lastCleanup = 0;
  const tick = async () => {
    if (busy || stopped) return;
    busy = true;
    try {
      if (!initialized) { await initializeRuntimeMetrics(); initialized = true; }
      const cache = publicImageCacheStats();
      const memory = process.memoryUsage();
      const container = await containerMemory();
      const metrics = {
        rss: memory.rss, heap: memory.heapUsed, external: memory.external,
        arrayBuffers: memory.arrayBuffers, ...container,
        cacheBytes: cache.originals.bytes + cache.variants.bytes,
        cache, delta: counterDelta(cache, previous),
      };
      await db.execute(sql`INSERT INTO runtime_samples(instance, sampled_at, metrics)
        VALUES (${instance}, now(), ${JSON.stringify(metrics)}::jsonb)`);
      // Advance only after a successful write, so failed writes don't lose counter increments.
      previous = cache;
      if (Date.now() - lastCleanup >= 86400_000) {
        await db.execute(sql`DELETE FROM runtime_samples WHERE sampled_at < now() - interval '60 days'`);
        lastCleanup = Date.now();
      }
    } catch (err) {
      logger.warn({ err }, "Runtime memory/cache sample failed; will retry in five minutes");
    } finally { busy = false; }
  };
  void tick();
  const timer = setInterval(() => void tick(), INTERVAL);
  timer.unref();
  return { stop() { stopped = true; clearInterval(timer); } };
}

export async function runtimeHistory(days: number) {
  const result = await db.execute(sql`
    SELECT to_char(sampled_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
      count(*)::int AS samples, count(DISTINCT instance)::int AS instances,
      percentile_cont(0.95) WITHIN GROUP (ORDER BY (metrics->>'rss')::float8) AS "rssP95",
      max((metrics->>'rss')::float8) AS "rssMax",
      max((metrics->>'heap')::float8) AS "heapMax",
      max((metrics->>'cacheBytes')::float8) AS "cacheMax",
      max((metrics->>'container')::float8) AS "containerMax",
      min((metrics->>'limit')::float8) AS "limitMin",
      max(100.0 * (metrics->>'container')::float8 / nullif((metrics->>'limit')::float8, 0)) AS "utilizationMax",
      sum((metrics->'delta'->>'hits')::float8) AS hits,
      sum((metrics->'delta'->>'misses')::float8) AS misses,
      sum((metrics->'delta'->>'evictions')::float8) AS evictions,
      sum((metrics->'delta'->>'failures')::float8) AS failures,
      sum((metrics->'delta'->>'coalesced')::float8) AS coalesced,
      sum((metrics->'delta'->>'rejected')::float8) AS rejected
    FROM runtime_samples
    WHERE sampled_at >= now() - ${days} * interval '1 day'
    GROUP BY 1 ORDER BY 1 DESC
  `);
  return { days, rows: result.rows };
}
