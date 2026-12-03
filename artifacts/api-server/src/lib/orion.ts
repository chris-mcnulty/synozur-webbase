import { logger } from "./logger";
import { createOrionTrafficReader } from "./orionTraffic";
import { fetchOrionDirect, resolveOrionBaseUrl } from "./orionConnection";

const ORION_BASE = resolveOrionBaseUrl(process.env.ORION_BASE_URL);
const ORION_KEY = process.env.ORION_PORTAL_KEY ?? "";

// ORION_DOMAIN is a last-resort fallback only (e.g. for the traffic poller
// which has no user session). All interactive portal routes derive the domain
// from the signed-in user's clientOrganization.approvedEmailDomains[0] so
// that cainc.com users see CA Inc data, synozur.com users see Synozur data, etc.
const ORION_DOMAIN_FALLBACK = process.env.ORION_DOMAIN ?? "synozur.com";

// ── In-memory cache ─────────────────────────────────────────────────────────

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}
const cache = new Map<string, CacheEntry<unknown>>();

function getCached<T>(key: string): T | null {
  const entry = cache.get(key) as CacheEntry<T> | undefined;
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) { cache.delete(key); return null; }
  return entry.data;
}
function setCached<T>(key: string, data: T, ttlMs: number) {
  cache.set(key, { data, expiresAt: Date.now() + ttlMs });
}

// ── HTTP client ──────────────────────────────────────────────────────────────

export class OrionError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
    this.name = "OrionError";
  }
}

async function orionFetch<T>(
  path: string,
  domain: string | null,
  params?: Record<string, string>,
): Promise<T> {
  if (!ORION_BASE || !ORION_KEY) {
    throw new OrionError(503, "Orion integration not configured (ORION_BASE_URL / ORION_PORTAL_KEY missing)");
  }
  const url = new URL(`${ORION_BASE}${path}`);
  if (domain) url.searchParams.set("domain", domain);
  if (params) {
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetchOrionDirect(url.toString(), ORION_KEY, controller.signal);
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      logger.warn({ status: res.status, path, domain, body }, "orion api error");
      throw new OrionError(res.status, `Orion API ${res.status}`);
    }
    return res.json() as Promise<T>;
  } finally {
    clearTimeout(timeout);
  }
}

// ── Types ────────────────────────────────────────────────────────────────────

export interface OrionModel {
  id: string;
  name: string;
  description: string;
  slug: string;
  dimensionCount: number;
  questionCount: number;
  avgScore?: number;
  tenantId: string;
}

export interface OrionCourse {
  id: string;
  title: string;
  slug: string;
  description: string;
  thumbnail: string | null;
  estimatedMinutes: number;
  moduleCount: number;
  tags: string[];
}

export interface OrionScoreDistributionEntry {
  level: string;
  count: number;
  percentage: number;
}

export interface OrionResultEntry {
  modelId: string;
  modelName: string;
  avgScore: number;
  responseCount: number;
  scoreDistribution: OrionScoreDistributionEntry[];
}

export interface OrionTrafficStats {
  totalPageViews: number;
  uniqueSessions: number;
  assessmentsStarted: number;
  assessmentsCompleted: number;
  courseEnrollments: number;
  from: string;
  to: string;
}

// ── TTLs ────────────────────────────────────────────────────────────────────

const TTL = 5 * 60_000;           // 5 min for list endpoints
// App-wide traffic explicitly omits the tenant-domain filter. Its read-through
// cache is separate from the legacy customer portal proxy.
export const readOrionTraffic = createOrionTrafficReader((from, to) =>
  orionFetch<unknown>("/api/galaxy/v1/portal/traffic", null, { from, to }),
);
const TTL_TRAFFIC = 60 * 60_000;

// ── Public API — every call takes an explicit domain ────────────────────────
//
// The domain comes from the signed-in user's clientOrganization.approvedEmailDomains[0],
// resolved by the route layer. This ensures cainc.com users see CA Inc Orion
// data and synozur.com users see Synozur data — never mixed.

// Normalize whatever envelope shape the Orion API returns into a plain array.
// Handles: bare array, { data: [] }, { items: [] }, { models/courses/results: [] }.
function toArray<T>(raw: unknown, ...fieldHints: string[]): T[] {
  if (raw == null) return [];
  if (Array.isArray(raw)) return raw as T[];
  if (typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    for (const key of [...fieldHints, "data", "items", "results"]) {
      if (Array.isArray(obj[key])) return obj[key] as T[];
    }
  }
  logger.warn({ raw }, "orion: unexpected non-array response — returning []");
  return [];
}

export const orion = {
  getModels: async (domain: string): Promise<OrionModel[]> => {
    const key = `models:${domain}`;
    const hit = getCached<OrionModel[]>(key);
    if (hit) return hit;
    const raw = await orionFetch<unknown>("/api/galaxy/v1/portal/models", domain);
    const data = toArray<OrionModel>(raw, "models");
    setCached(key, data, TTL);
    return data;
  },

  getCourses: async (domain: string): Promise<OrionCourse[]> => {
    const key = `courses:${domain}`;
    const hit = getCached<OrionCourse[]>(key);
    if (hit) return hit;
    const raw = await orionFetch<unknown>("/api/galaxy/v1/portal/courses", domain);
    const data = toArray<OrionCourse>(raw, "courses").map((c) => ({
      ...c,
      tags: Array.isArray(c.tags) ? c.tags : [],
    }));
    setCached(key, data, TTL);
    return data;
  },

  getResults: async (domain: string): Promise<OrionResultEntry[]> => {
    const key = `results:${domain}`;
    const hit = getCached<OrionResultEntry[]>(key);
    if (hit) return hit;
    const raw = await orionFetch<unknown>("/api/galaxy/v1/portal/results", domain);
    const data = toArray<OrionResultEntry>(raw, "results").map((r) => ({
      ...r,
      scoreDistribution: Array.isArray(r.scoreDistribution) ? r.scoreDistribution : [],
    }));
    setCached(key, data, TTL);
    return data;
  },

  // Traffic uses the fallback domain — it is called by the background poller,
  // not a user session, so there is no per-org context available.
  getTraffic: async (from?: string, to?: string): Promise<OrionTrafficStats> => {
    const p: Record<string, string> = {};
    if (from) p.from = from;
    if (to) p.to = to;
    const key = `traffic:${from ?? ""}:${to ?? ""}`;
    const hit = getCached<OrionTrafficStats>(key);
    if (hit) return hit;
    const data = await orionFetch<OrionTrafficStats>("/api/galaxy/v1/portal/traffic", ORION_DOMAIN_FALLBACK, p);
    setCached(key, data, TTL_TRAFFIC);
    return data;
  },

  bustCache: (prefix: string) => {
    for (const k of cache.keys()) {
      if (k.startsWith(prefix)) cache.delete(k);
    }
  },
};
