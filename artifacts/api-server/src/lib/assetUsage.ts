import { getTableColumns, or, sql } from "drizzle-orm";
import type { AnyPgTable } from "drizzle-orm/pg-core";
import {
  db, assetsTable, mediaTable, postsTable, eventsTable, whitePapersTable,
  collateralTable, collateralResourcesTable, landingPagesTable, servicesTable,
  solutionsTable, serviceMethodologiesTable, solutionCapabilitiesTable,
  caseStudiesTable, applicationsTable, modelsTable, workshopsTable, videosTable,
  polarisEpisodesTable, siteSettingsTable, contentParentPagesTable, teamMembersTable,
  boardProfilesTable, partnerDescriptionsTable, aboutValuesTable, faqItemsTable,
  bookingsTable, eventSpeakersTable, eventSessionsTable, faqCategoriesTable,
  clientTestimonialsTable, jobPostingsTable,
} from "@workspace/db";
import { siteOrigin } from "./siteOrigin";

export type UsageIdentity = {
  assetIds: string[];
  mediaIds: string[];
  urls: string[];
  origins: string[];
};

function normalizeUrl(value: string, origins: string[]): string | null {
  try {
    const url = new URL(value.replace(/&amp;/g, "&").replace(/&#38;/g, "&"), siteOrigin());
    const local = origins.includes(url.origin);
    // Query strings select renditions/downloads of the same local object.
    if (local && /^\/(?:api\/storage\/)?objects\//.test(url.pathname)) {
      return decodeURIComponent(url.pathname.replace(/^\/api\/storage/, ""));
    }
    return `${url.origin}${decodeURIComponent(url.pathname)}${url.search}`;
  } catch {
    return null;
  }
}

/** Match typed IDs and whole URL tokens, never arbitrary numeric substrings. */
export function usageFields(record: Record<string, unknown>, identity: UsageIdentity): string[] {
  const urls = new Set(identity.urls.map((url) => normalizeUrl(url, identity.origins)).filter(Boolean));
  const visit = (value: unknown, key: string): boolean => {
    if (value == null) return false;
    if (/asset_?id$/i.test(key) && identity.assetIds.includes(String(value))) return true;
    if (typeof value === "string") {
      if (identity.mediaIds.includes(value)) return true;
      const tokens = value.replace(/\\\//g, "/").match(/(?:https?:\/\/|\/(?:api\/storage\/)?objects\/)[^\s"'<>`\\]+/g) ?? [];
      return tokens.some((token) => {
        // Markdown destinations may end with a closing parenthesis.
        return [token, token.replace(/[),.;]+$/, "")].some((url) => {
          const normalized = normalizeUrl(url, identity.origins);
          return normalized !== null && urls.has(normalized);
        });
      });
    }
    if (Array.isArray(value)) return value.some((entry) => visit(entry, key));
    if (typeof value === "object") {
      return Object.entries(value).some(([childKey, child]) => visit(child, childKey));
    }
    return false;
  };
  return Object.entries(record).filter(([key, value]) => {
    // Serializers prefer the media pointer over the parallel legacy pointer.
    if (/AssetId$/.test(key) && record[key.replace(/AssetId$/, "MediaId")]) return false;
    return visit(value, key);
  }).map(([key]) => key);
}

type ContentSource = { table: AnyPgTable; kind: string; prefix: string; fixedPath?: string };

// Only editorial/public content is inspected: never users, submissions,
// private customer pages, audit logs or revision snapshots.
const sources: ContentSource[] = [
  { table: postsTable, kind: "Insight", prefix: "/insights" },
  { table: eventsTable, kind: "Event", prefix: "/events" },
  { table: eventSpeakersTable, kind: "Event speaker", prefix: "" },
  { table: eventSessionsTable, kind: "Event session", prefix: "" },
  { table: whitePapersTable, kind: "White paper", prefix: "/white-papers" },
  { table: collateralTable, kind: "Library item", prefix: "/library" },
  { table: collateralResourcesTable, kind: "Companion resource", prefix: "" },
  { table: landingPagesTable, kind: "Landing page", prefix: "" },
  { table: servicesTable, kind: "Service", prefix: "/services" },
  { table: solutionsTable, kind: "Solution", prefix: "/solutions" },
  { table: serviceMethodologiesTable, kind: "Service methodology", prefix: "" },
  { table: solutionCapabilitiesTable, kind: "Solution capability", prefix: "" },
  { table: caseStudiesTable, kind: "Case study", prefix: "/case-studies" },
  { table: applicationsTable, kind: "Application", prefix: "/applications" },
  { table: modelsTable, kind: "Model", prefix: "/models" },
  { table: workshopsTable, kind: "Workshop", prefix: "/workshops" },
  { table: videosTable, kind: "Video", prefix: "/videos" },
  { table: polarisEpisodesTable, kind: "Podcast episode", prefix: "/polaris" },
  { table: siteSettingsTable, kind: "Site-wide settings", prefix: "", fixedPath: "/" },
  { table: contentParentPagesTable, kind: "List page", prefix: "" },
  { table: teamMembersTable, kind: "Team member", prefix: "/team" },
  { table: boardProfilesTable, kind: "Board member", prefix: "/board" },
  { table: partnerDescriptionsTable, kind: "Partner", prefix: "", fixedPath: "/partners" },
  { table: aboutValuesTable, kind: "About section", prefix: "", fixedPath: "/about" },
  { table: clientTestimonialsTable, kind: "Testimonial", prefix: "", fixedPath: "/about" },
  { table: faqItemsTable, kind: "FAQ", prefix: "", fixedPath: "/faq" },
  { table: faqCategoriesTable, kind: "FAQ category", prefix: "/faq" },
  { table: jobPostingsTable, kind: "Job posting", prefix: "/careers/jobs" },
  { table: bookingsTable, kind: "Booking page", prefix: "/start" },
];

export async function findAssetUsage(
  source: "asset" | "media", id: string, requestOrigin: string,
) {
  const row = source === "asset"
    ? await db.query.assetsTable.findFirst({ where: sql`${assetsTable.id} = ${Number(id)}` })
    : await db.query.mediaTable.findFirst({ where: sql`${mediaTable.id} = ${id}` });
  if (!row) return null;

  // Both generations can name the same stable download URL.
  const [assets, media] = await Promise.all([
    db.select({ id: assetsTable.id }).from(assetsTable).where(sql`${assetsTable.storageKey} = ${row.storageKey}`),
    db.select({ id: mediaTable.id, publicUrl: mediaTable.publicUrl }).from(mediaTable).where(sql`${mediaTable.storageKey} = ${row.storageKey}`),
  ]);
  const identity: UsageIdentity = {
    assetIds: assets.map((asset) => String(asset.id)),
    mediaIds: media.map((item) => item.id),
    urls: [row.storageKey, `/api/storage${row.storageKey}`, ...media.map((item) => item.publicUrl)],
    origins: [...new Set([siteOrigin(), requestOrigin])],
  };
  // Coarse SQL candidate filtering followed by exact typed-ID/URL matching.
  // No result cap: a truncated list would understate replacement impact.
  const needles = [...identity.mediaIds, ...identity.urls];
  const groups = await Promise.all(sources.map(async (entry) => {
    const columns = getTableColumns(entry.table);
    const predicates = Object.entries(columns).flatMap(([key, column]) => {
      if (/AssetId$/.test(key)) {
        return identity.assetIds.map((assetId) => sql`${column}::text = ${assetId}`);
      }
      if (!["string", "json", "array"].includes(column.dataType) || column.generated) return [];
      return needles.map((needle) => sql`strpos(${column}::text, ${needle}) > 0`);
    });
    if (!predicates.length) return [];
    const rows = await db.select().from(entry.table).where(or(...predicates));
    return rows.flatMap((record) => {
      if (record.deletedAt) return [];
      const fields = usageFields(record, identity);
      if (!fields.length) return [];
      return [{
        kind: entry.kind, id: String(record.id),
        title: String(record.title || record.name || record.label || record.heroHeadline || entry.kind),
        path: entry.fixedPath ?? (record.slug ? `${entry.prefix}/${encodeURIComponent(String(record.slug))}` : null),
        status: record.status == null ? (record.active === false ? "inactive" : null) : String(record.status),
        fields,
        parentId: record.collateralId ?? record.serviceId ?? record.solutionId ?? record.eventId,
      }];
    });
  }));
  const items = groups.flat();
  // Child records link to the actual parent page, not a fabricated child URL.
  await Promise.all(items.map(async (item) => {
    const parentTable = item.kind === "Companion resource" ? collateralTable
      : item.kind === "Service methodology" ? servicesTable
      : item.kind === "Solution capability" ? solutionsTable
      : ["Event speaker", "Event session"].includes(item.kind) ? eventsTable : null;
    if (!parentTable || !item.parentId) return;
    const [parent] = await db.select({ slug: parentTable.slug, title: parentTable.title })
      .from(parentTable).where(sql`${parentTable.id} = ${item.parentId}`).limit(1);
    if (parent) {
      const prefix = item.kind === "Companion resource" ? "/library"
        : item.kind === "Service methodology" ? "/services"
        : item.kind === "Solution capability" ? "/solutions" : "/events";
      item.path = `${prefix}/${encodeURIComponent(parent.slug)}`;
      item.title = `${parent.title} — ${item.title}`;
    }
  }));
  items.sort((a, b) => a.kind.localeCompare(b.kind) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  const warnings = [
    "Includes stored references in published and unpublished content, not external websites, previously downloaded files, or revision history.",
  ];
  if (items.some((item) => item.kind === "Site-wide settings")) {
    warnings.push("Site-wide settings can affect the homepage, shared branding, and default social previews across many pages.");
  }
  if (source === "asset" && media.length) {
    warnings.push("A media entry shares this URL and takes priority when serving downloads. Replacing this legacy entry may not change the served file.");
  }
  return {
    items: items.map(({ parentId: _parentId, ...item }) => item),
    total: items.length, warnings,
  };
}
