import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { publicImageCacheStats } from "./storage/publicImageCache";
import { logger } from "./logger";

const instance = randomUUID(); // New identity per process; counters never span restarts.
const INTERVAL = 5 * 60 * 1000;

/**
 * Alert policy. A single transient sample never alerts: pressure must hold for
 * CONSECUTIVE samples of the same process with no sampling gap between them.
 * Notification behaviour (deliberately in-app only until external delivery is
 * agreed): warnings appear on the admin Site health page, and each process logs
 * one warning when it enters sustained pressure and one info when it clears.
 * No email/Teams/etc. messages are sent.
 */
export const RUNTIME_THRESHOLDS = {
  warnPercent: 85,
  criticalPercent: 95,
  consecutiveSamples: 3,
  intervalMinutes: INTERVAL / 60_000,
  // Two samples are "consecutive" only if no scheduled sample was missed between
  // them: interval plus scheduling tolerance (< 2 intervals). Separate from staleness.
  continuityMinutes: 7.5,
  // A sample is late after three missed intervals; monitoring is "stopped" after an hour.
  staleAfterMinutes: 15,
  stoppedAfterMinutes: 60,
  lookbackHours: 24,
} as const;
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

/** Shared continuity rule for both the API evaluator and the in-process log streak. */
export function isContiguous(previous: Date, next: Date): boolean {
  return next.getTime() - previous.getTime() <= RUNTIME_THRESHOLDS.continuityMinutes * 60_000;
}

/** Next pressure-streak length after a successful sample; a missed interval restarts the streak. */
export function nextHighStreak(streak: number, lastAt: Date | null, at: Date, pct: number | null): number {
  if (pct == null || pct < RUNTIME_THRESHOLDS.warnPercent) return 0;
  return streak > 0 && lastAt && isContiguous(lastAt, at) ? streak + 1 : 1;
}

export function utilization(container: number | null, limit: number | null): number | null {
  return container != null && limit ? (100 * container) / limit : null;
}

// Sampler health for THIS process only (other instances report via their samples).
const sampler = { lastSuccessAt: null as Date | null, lastFailureAt: null as Date | null, consecutiveFailures: 0 };

export function startRuntimeMetrics() {
  let previous: Stats | undefined;
  let busy = false, initialized = false, stopped = false, lastCleanup = 0;
  let highStreak = 0, alerting = false, lastSampleAt: Date | null = null;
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
      const sampledAt = new Date();
      sampler.lastSuccessAt = sampledAt; sampler.consecutiveFailures = 0;
      const pct = utilization(container.container, container.limit);
      // Failed writes or delayed ticks leave a gap in lastSampleAt, so the streak restarts.
      highStreak = nextHighStreak(highStreak, lastSampleAt, sampledAt, pct);
      lastSampleAt = sampledAt;
      if (!alerting && highStreak >= RUNTIME_THRESHOLDS.consecutiveSamples) {
        alerting = true;
        logger.warn({ utilization: pct, samples: highStreak }, "Sustained container memory pressure");
      } else if (alerting && (pct == null || pct < RUNTIME_THRESHOLDS.warnPercent)) {
        alerting = false;
        logger.info({ utilization: pct }, "Container memory pressure cleared");
      }
      if (Date.now() - lastCleanup >= 86400_000) {
        await db.execute(sql`DELETE FROM runtime_samples WHERE sampled_at < now() - interval '60 days'`);
        lastCleanup = Date.now();
      }
    } catch (err) {
      sampler.lastFailureAt = new Date(); sampler.consecutiveFailures += 1;
      logger.warn({ err, consecutiveFailures: sampler.consecutiveFailures }, "Runtime memory/cache sample failed; will retry in five minutes");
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
  return { days, rows: result.rows, status: await runtimeStatus() };
}

export type RuntimeSample = { instance: string; sampledAt: Date; container: number | null; limit: number | null };
export type RuntimeAlert = {
  kind: "no_samples" | "stale_samples" | "sampler_failing" | "sustained_pressure" | "limit_unknown" | "sampling_gap" | "restart";
  severity: "info" | "warning" | "critical";
  instance: string | null;
  since: string | null;
  message: string;
};
type SamplerState = typeof sampler;

const rank = { info: 0, warning: 1, critical: 2 } as const;
const short = (id: string) => id.slice(0, 8);
const minutes = (ms: number) => Math.round(ms / 60_000);

/**
 * Pure evaluation of recent samples (any order). Distinguishes: no data / stale
 * data (monitoring stopped), unknown limits (pressure unknowable, NOT healthy),
 * sampling gaps inside one process, process restarts, and sustained pressure.
 */
export function evaluateRuntimeStatus(samples: RuntimeSample[], now: Date, own: SamplerState = sampler) {
  const t = RUNTIME_THRESHOLDS;
  const staleMs = t.staleAfterMinutes * 60_000;
  const alerts: RuntimeAlert[] = [];
  const byInstance = new Map<string, RuntimeSample[]>();
  for (const s of [...samples].sort((a, b) => a.sampledAt.getTime() - b.sampledAt.getTime())) {
    (byInstance.get(s.instance) ?? byInstance.set(s.instance, []).get(s.instance)!).push(s);
  }
  const latest = samples.reduce<Date | null>((m, s) => (!m || s.sampledAt > m ? s.sampledAt : m), null);
  const ageMinutes = latest ? (now.getTime() - latest.getTime()) / 60_000 : null;

  if (own.consecutiveFailures > 0) {
    alerts.push({ kind: "sampler_failing", severity: own.consecutiveFailures >= t.consecutiveSamples ? "warning" : "info", instance: short(instance),
      since: own.lastFailureAt?.toISOString() ?? null,
      message: `The serving process failed its last ${own.consecutiveFailures} sample write(s); readings may be missing.` });
  }
  if (!latest) {
    alerts.push({ kind: "no_samples", severity: "warning", instance: null, since: null,
      message: `No memory samples in the last ${t.lookbackHours} hours. Monitoring is not recording; this is not zero usage.` });
  } else if (ageMinutes! >= t.staleAfterMinutes) {
    alerts.push({ kind: "stale_samples", severity: ageMinutes! >= t.stoppedAfterMinutes ? "critical" : "warning", instance: null,
      since: latest.toISOString(),
      message: `Latest memory sample is ${Math.round(ageMinutes!)} minutes old (expected every ${t.intervalMinutes}). Monitoring appears stopped; current memory is unknown.` });
  }

  const current: string[] = [];
  const ordered = [...byInstance.entries()].sort((a, b) => a[1][0].sampledAt.getTime() - b[1][0].sampledAt.getTime());
  ordered.forEach(([id, list], i) => {
    const last = list[list.length - 1];
    const isCurrent = now.getTime() - last.sampledAt.getTime() < staleMs;
    if (isCurrent) current.push(id);

    for (let j = 1; j < list.length; j++) {
      const gap = list[j].sampledAt.getTime() - list[j - 1].sampledAt.getTime();
      if (!isContiguous(list[j - 1].sampledAt, list[j].sampledAt)) alerts.push({ kind: "sampling_gap", severity: "info", instance: short(id), since: list[j - 1].sampledAt.toISOString(),
        message: `No samples for ${minutes(gap)} minutes while this process was running; usage during the gap is unknown.` });
    }

    // A process that started after another one's samples ended is a restart (or a new instance).
    const previousEnded = ordered.slice(0, i).map(([, l]) => l[l.length - 1]).filter(s => s.sampledAt <= list[0].sampledAt);
    if (i > 0 && previousEnded.length) {
      const prev = previousEnded.reduce((a, b) => (b.sampledAt > a.sampledAt ? b : a));
      const prevPct = utilization(prev.container, prev.limit);
      const underPressure = prevPct != null && prevPct >= t.warnPercent;
      alerts.push({ kind: "restart", severity: underPressure ? "warning" : "info", instance: short(id), since: list[0].sampledAt.toISOString(),
        message: underPressure
          ? `New process started after the previous one ended at ${prevPct!.toFixed(0)}% of its memory limit (possible out-of-memory restart).`
          : "New server process started (restart, deployment or added instance); counters reset." });
    }

    // Sustained pressure: trailing run of contiguous high samples in this process.
    let run = 0, critical = 0;
    for (let j = list.length - 1; j >= 0; j--) {
      const pct = utilization(list[j].container, list[j].limit);
      if (pct == null || pct < t.warnPercent) break;
      if (j < list.length - 1 && !isContiguous(list[j].sampledAt, list[j + 1].sampledAt)) break;
      run++;
      if (pct >= t.criticalPercent && critical === run - 1) critical++;
    }
    if (isCurrent && run >= t.consecutiveSamples) {
      const start = list[list.length - run];
      const pct = utilization(last.container, last.limit)!;
      alerts.push({ kind: "sustained_pressure", severity: critical >= t.consecutiveSamples ? "critical" : "warning", instance: short(id),
        since: start.sampledAt.toISOString(),
        message: `Container memory has stayed at or above ${t.warnPercent}% for ${run} consecutive samples (now ${pct.toFixed(0)}%).` });
    }
  });

  const knownLimit = current.filter(id => { const l = byInstance.get(id)!; return l[l.length - 1].limit != null; });
  if (current.length && knownLimit.length < current.length) {
    alerts.push({ kind: "limit_unknown", severity: "info", instance: null, since: null,
      message: `The runtime does not expose a container memory limit for ${current.length - knownLimit.length} of ${current.length} current process(es); pressure cannot be evaluated for them (per-process RAM is still recorded).` });
  }

  alerts.sort((a, b) => rank[b.severity] - rank[a.severity] || (b.since ?? "").localeCompare(a.since ?? ""));
  const worst = alerts.reduce<RuntimeAlert["severity"] | null>((w, a) => (!w || rank[a.severity] > rank[w] ? a.severity : w), null);
  const level = worst === "critical" || worst === "warning" ? worst
    : !current.length || knownLimit.length < current.length ? "unknown" : "ok";
  return {
    level, evaluatedAt: now.toISOString(), latestSampleAt: latest?.toISOString() ?? null,
    latestSampleAgeMinutes: ageMinutes == null ? null : Math.round(ageMinutes),
    currentProcesses: current.length, processesSeen: byInstance.size,
    thresholds: { ...t }, alerts,
  };
}

export async function runtimeStatus() {
  const result = await db.execute(sql`
    SELECT instance, sampled_at AS "sampledAt",
      (metrics->>'container')::float8 AS container, (metrics->>'limit')::float8 AS "limit"
    FROM runtime_samples
    WHERE sampled_at >= now() - ${RUNTIME_THRESHOLDS.lookbackHours} * interval '1 hour'
    ORDER BY sampled_at
  `);
  const samples = (result.rows as Array<{ instance: string; sampledAt: Date | string; container: number | null; limit: number | null }>)
    .map(r => ({ ...r, sampledAt: new Date(r.sampledAt) }));
  return evaluateRuntimeStatus(samples, new Date());
}
