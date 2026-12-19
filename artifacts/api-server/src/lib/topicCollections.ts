import { and, desc, eq, ilike, inArray, isNull, notLike, or, sql, type SQL } from "drizzle-orm";
import {
  db,
  postsTable,
  whitePapersTable,
  polarisEpisodesTable,
  videosTable,
  caseStudiesTable,
  applicationsTable,
  modelsTable,
  collateralTable,
  mediaTable,
  landingPagesTable,
  landingPageBlocks,
  type CollectionItem,
  type CollectionItemKind,
  type CollectionBlock,
  type LandingPage,
  type LandingPageBlock,
} from "@workspace/db";
import { canonicalUrlForCollateral } from "@workspace/api-zod";

// Topic collections — resolution of curated landing-page items against
// their source records. Linked items take title / description / thumbnail
// from the source at read time so edits to a white paper show up on every
// topic page that lists it. Visibility mirrors each type's public route:
// an item that isn't publicly visible is hidden on the public page and
// appears automatically once it's published.

export type LinkedKind = Exclude<CollectionItemKind, "external">;

const DOCUMENT_TYPE_LABELS = {
  whitepaper: "White paper",
  ebook: "eBook",
  report: "Report",
  guide: "Guide",
} satisfies Record<NonNullable<typeof whitePapersTable.$inferSelect.docType>, string>;

export function documentTypeLabel(docType: typeof whitePapersTable.$inferSelect.docType): string {
  return docType ? DOCUMENT_TYPE_LABELS[docType] : "White paper";
}

export interface SourceSummary {
  kind: LinkedKind;
  id: string;
  title: string;
  description: string;
  imageUrl: string;
  url: string;
  external: boolean;
  typeLabel: string;
  visible: boolean;
  // Raw source status for admin display ("draft", "published", …).
  status: string;
}

export interface ResolvedCollectionItem {
  kind: CollectionItemKind;
  refId: string | null;
  title: string;
  description: string;
  imageUrl: string;
  url: string;
  external: boolean;
  typeLabel: string;
  visible: boolean;
  // True when the referenced source row no longer exists.
  missing: boolean;
  status: string;
}

const COLLATERAL_TYPE_LABEL: Record<string, string> = {
  webinar: "Webinar",
  white_paper: "White paper",
  case_study: "Case study",
  podcast: "Podcast",
  model: "Model",
  training: "Training",
  event: "Event",
  insight: "Insight",
  video: "Video",
  ebook: "eBook",
  application: "Application",
  workshop: "Workshop",
  landing_page: "Topic page",
};

export const KIND_LABEL: Record<LinkedKind, string> = {
  post: "Insight",
  white_paper: "White paper",
  polaris_episode: "Podcast",
  video: "Video",
  case_study: "Case study",
  application: "Application",
  model: "Model",
  collateral: "Library item",
};

// Collateral rows mirrored from a source table we already expose as its
// own kind. Excluded from the "collateral" picker so the same item isn't
// offered twice.
const MIRRORED_SOURCE_PREFIXES = [
  "post:",
  "white_paper:",
  "video:",
  "case_study:",
  "application:",
  "model:",
  "polaris_episode:",
];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Date-granularity publish check, matching the public detail routes.
const reached = (col: unknown): SQL =>
  sql`(${col} is null or ${col} < date_trunc('day', now() at time zone 'utc') + interval '1 day')`;
const notEnded = (col: unknown): SQL => sql`(${col} is null or ${col} > now())`;

function isExternalUrl(u: string): boolean {
  return /^[a-z][a-z0-9+.-]*:/i.test(u) || u.startsWith("//");
}

interface Query {
  ids?: string[];
  q?: string;
  limit?: number;
}

// Per-kind loaders. Each returns SourceSummary rows for either a set of
// ids (resolution) or a title search (picker).
type Loader = (query: Query) => Promise<SourceSummary[]>;

function filterFor(idCol: unknown, titleCol: unknown, query: Query): SQL | undefined {
  if (query.ids) return inArray(idCol as never, query.ids);
  if (query.q) return ilike(titleCol as never, `%${query.q}%`);
  return undefined;
}

const loaders: Record<LinkedKind, Loader> = {
  post: async (query) => {
    const t = postsTable;
    const rows = await db
      .select({
        id: t.id,
        slug: t.slug,
        title: t.title,
        excerpt: t.excerpt,
        subtitle: t.subtitle,
        status: t.status,
        image: mediaTable.publicUrl,
        visible: sql<boolean>`(${t.deletedAt} is null and ${t.status} = 'published' and ${t.publishedAt} is not null and ${reached(t.publishedAt)})`,
      })
      .from(t)
      .leftJoin(mediaTable, eq(mediaTable.id, t.heroImageId))
      .where(and(isNull(t.deletedAt), filterFor(t.id, t.title, query)))
      .orderBy(desc(t.publishedAt))
      .limit(query.limit ?? 500);
    return rows.map((r) => ({
      kind: "post" as const,
      id: r.id,
      title: r.title,
      description: r.excerpt || r.subtitle || "",
      imageUrl: r.image ?? "",
      url: `/insights/${r.slug}`,
      external: false,
      typeLabel: "Insight",
      visible: Boolean(r.visible),
      status: String(r.status),
    }));
  },
  white_paper: async (query) => {
    const t = whitePapersTable;
    const rows = await db
      .select({
        id: t.id,
        slug: t.slug,
        title: t.title,
        desc: t.shortDescription,
        subtitle: t.subtitle,
        image: t.heroImage,
        docType: t.docType,
        status: t.status,
        visible: sql<boolean>`(${t.active} and ${t.deletedAt} is null and ${t.status} = 'published' and ${reached(t.publishedAt)} and ${notEnded(t.unpublishedAt)})`,
      })
      .from(t)
      .where(and(isNull(t.deletedAt), filterFor(t.id, t.title, query)))
      .orderBy(desc(t.publishedAt))
      .limit(query.limit ?? 500);
    return rows.map((r) => ({
      kind: "white_paper" as const,
      id: r.id,
      title: r.title,
      description: r.desc || r.subtitle || "",
      imageUrl: r.image ?? "",
      url: `/white-papers/${r.slug}`,
      external: false,
      typeLabel: documentTypeLabel(r.docType),
      visible: Boolean(r.visible),
      status: String(r.status),
    }));
  },
  polaris_episode: async (query) => {
    const t = polarisEpisodesTable;
    const rows = await db
      .select({
        id: t.id,
        slug: t.slug,
        title: t.title,
        desc: t.summary,
        image: t.artworkUrl,
        status: t.status,
        visible: sql<boolean>`(${t.active} and ${t.deletedAt} is null and ${t.status} = 'published' and ${reached(t.publishedAt)} and ${notEnded(t.unpublishedAt)})`,
      })
      .from(t)
      .where(and(isNull(t.deletedAt), filterFor(t.id, t.title, query)))
      .orderBy(desc(t.publishedAt))
      .limit(query.limit ?? 500);
    return rows.map((r) => ({
      kind: "polaris_episode" as const,
      id: r.id,
      title: r.title,
      description: r.desc ?? "",
      imageUrl: r.image ?? "",
      url: `/polaris/${r.slug}`,
      external: false,
      typeLabel: "Podcast",
      visible: Boolean(r.visible),
      status: String(r.status),
    }));
  },
  video: async (query) => {
    const t = videosTable;
    const rows = await db
      .select({
        id: t.id,
        slug: t.slug,
        title: t.title,
        desc: t.shortDescription,
        hero: t.heroImage,
        thumb: t.thumbnailUrl,
        status: t.status,
        visible: sql<boolean>`(${t.active} and ${t.deletedAt} is null and ${t.status} = 'published' and ${reached(t.publishedAt)} and ${notEnded(t.unpublishedAt)})`,
      })
      .from(t)
      .where(and(isNull(t.deletedAt), filterFor(t.id, t.title, query)))
      .orderBy(desc(t.publishedAt))
      .limit(query.limit ?? 500);
    return rows.map((r) => ({
      kind: "video" as const,
      id: r.id,
      title: r.title,
      description: r.desc ?? "",
      imageUrl: r.hero || r.thumb || "",
      url: `/videos/${r.slug}`,
      external: false,
      typeLabel: "Video",
      visible: Boolean(r.visible),
      status: String(r.status),
    }));
  },
  case_study: async (query) => {
    const t = caseStudiesTable;
    const rows = await db
      .select({
        id: t.id,
        slug: t.slug,
        title: t.title,
        desc: t.summary,
        hero: t.heroImage,
        logo: t.clientLogo,
        status: t.status,
        visible: sql<boolean>`(${t.active} and ${t.deletedAt} is null and ${t.status} = 'published' and ${reached(t.publishedAt)} and ${notEnded(t.unpublishedAt)})`,
      })
      .from(t)
      .where(and(isNull(t.deletedAt), filterFor(t.id, t.title, query)))
      .orderBy(desc(t.publishedAt))
      .limit(query.limit ?? 500);
    return rows.map((r) => ({
      kind: "case_study" as const,
      id: r.id,
      title: r.title,
      description: r.desc ?? "",
      imageUrl: r.hero || r.logo || "",
      url: `/case-studies/${r.slug}`,
      external: false,
      typeLabel: "Case study",
      visible: Boolean(r.visible),
      status: String(r.status),
    }));
  },
  application: async (query) => {
    const t = applicationsTable;
    const rows = await db
      .select({
        id: t.id,
        slug: t.slug,
        title: t.title,
        name: t.name,
        tagline: t.tagline,
        summary: t.shortSummary,
        screenshot: t.screenshot,
        logo: t.logo,
        status: t.status,
        visible: sql<boolean>`(${t.active} and ${t.deletedAt} is null and ${t.status} = 'published' and ${reached(t.publishedAt)} and ${notEnded(t.unpublishedAt)})`,
      })
      .from(t)
      .where(
        and(
          isNull(t.deletedAt),
          query.ids
            ? inArray(t.id, query.ids)
            : query.q
              ? or(ilike(t.title, `%${query.q}%`), ilike(t.name, `%${query.q}%`))
              : undefined,
        ),
      )
      .orderBy(desc(t.publishedAt))
      .limit(query.limit ?? 500);
    return rows.map((r) => ({
      kind: "application" as const,
      id: r.id,
      title: r.name || r.title,
      description: r.tagline || r.summary || "",
      imageUrl: r.screenshot || r.logo || "",
      url: `/applications/${r.slug}`,
      external: false,
      typeLabel: "Application",
      visible: Boolean(r.visible),
      status: String(r.status),
    }));
  },
  model: async (query) => {
    const t = modelsTable;
    const rows = await db
      .select({
        id: t.id,
        slug: t.slug,
        title: t.title,
        desc: t.shortDescription,
        image: t.heroImage,
        status: t.status,
        visible: sql<boolean>`(${t.active} and ${t.deletedAt} is null and ${t.status} = 'published' and ${reached(t.publishedAt)} and ${notEnded(t.unpublishedAt)})`,
      })
      .from(t)
      .where(and(isNull(t.deletedAt), filterFor(t.id, t.title, query)))
      .orderBy(desc(t.publishedAt))
      .limit(query.limit ?? 500);
    return rows.map((r) => ({
      kind: "model" as const,
      id: r.id,
      title: r.title,
      description: r.desc ?? "",
      imageUrl: r.image ?? "",
      url: `/models/${r.slug}`,
      external: false,
      typeLabel: "Model",
      visible: Boolean(r.visible),
      status: String(r.status),
    }));
  },
  collateral: async (query) => {
    const t = collateralTable;
    const conds: (SQL | undefined)[] = [filterFor(t.id, t.title, query)];
    if (!query.ids) {
      // Picker: hide soft-deleted rows and mirrors of kinds offered directly.
      conds.push(isNull(t.deletedAt));
      conds.push(isNull(t.polarisEpisodeId));
      conds.push(
        or(
          isNull(t.sourceId),
          and(...MIRRORED_SOURCE_PREFIXES.map((p) => notLike(t.sourceId, `${p}%`))),
        ),
      );
    }
    const rows = await db
      .select()
      .from(t)
      .where(and(...conds))
      .orderBy(desc(t.publishedAt))
      .limit(query.limit ?? 500);
    return rows.map((r) => ({
      kind: "collateral" as const,
      id: r.id,
      title: r.title,
      description: r.description || r.subtitle || "",
      imageUrl: r.heroImage ?? "",
      url: r.url || canonicalUrlForCollateral(r.type, r.slug),
      external: r.external || isExternalUrl(r.url ?? ""),
      typeLabel: COLLATERAL_TYPE_LABEL[r.type] ?? "Library item",
      // Collateral mirrors are soft-deleted / deactivated when their source
      // is unpublished, so active + not deleted is the visibility rule.
      // (Events carry a future publishedAt = start date, so no date check.)
      visible: r.active && !r.deletedAt,
      status: r.deletedAt ? "removed" : r.active ? "published" : "inactive",
    }));
  },
};

export const LINKED_KINDS = Object.keys(loaders) as LinkedKind[];

function refKey(kind: string, id: string): string {
  return `${kind}:${id}`;
}

// Bulk-load every referenced source in one query per kind.
export async function loadSources(
  refs: { kind: CollectionItemKind; refId?: string | null }[],
): Promise<Map<string, SourceSummary>> {
  const byKind = new Map<LinkedKind, Set<string>>();
  for (const r of refs) {
    if (r.kind === "external" || !r.refId || !UUID_RE.test(r.refId)) continue;
    const set = byKind.get(r.kind) ?? new Set<string>();
    set.add(r.refId);
    byKind.set(r.kind, set);
  }
  const out = new Map<string, SourceSummary>();
  await Promise.all(
    [...byKind.entries()].map(async ([kind, ids]) => {
      const rows = await loaders[kind]({ ids: [...ids] });
      for (const row of rows) out.set(refKey(kind, row.id), row);
    }),
  );
  return out;
}

export function resolveItem(
  item: CollectionItem,
  sources: Map<string, SourceSummary>,
): ResolvedCollectionItem {
  const pick = (override: string | null | undefined, fallback: string) =>
    override && override.trim() ? override.trim() : fallback;
  if (item.kind === "external") {
    const url = (item.url ?? "").trim();
    return {
      kind: "external",
      refId: null,
      title: (item.title ?? "").trim(),
      description: (item.description ?? "").trim(),
      imageUrl: (item.imageUrl ?? "").trim(),
      url,
      external: isExternalUrl(url),
      typeLabel: pick(item.label, isExternalUrl(url) ? "External" : "Link"),
      visible: Boolean(url && item.title?.trim()),
      missing: false,
      status: "published",
    };
  }
  const src = item.refId ? sources.get(refKey(item.kind, item.refId)) : undefined;
  if (!src) {
    return {
      kind: item.kind,
      refId: item.refId ?? null,
      title: pick(item.title, "(missing item)"),
      description: (item.description ?? "").trim(),
      imageUrl: (item.imageUrl ?? "").trim(),
      url: "",
      external: false,
      typeLabel: pick(item.label, KIND_LABEL[item.kind]),
      visible: false,
      missing: true,
      status: "missing",
    };
  }
  return {
    kind: item.kind,
    refId: src.id,
    title: pick(item.title, src.title),
    description: pick(item.description, src.description),
    imageUrl: pick(item.imageUrl, src.imageUrl),
    url: src.url,
    external: src.external,
    typeLabel: pick(item.label, src.typeLabel),
    visible: src.visible,
    missing: false,
    status: src.status,
  };
}

export async function resolveItems(items: CollectionItem[]): Promise<ResolvedCollectionItem[]> {
  const sources = await loadSources(items);
  return items.map((it) => resolveItem(it, sources));
}

// Public shape: collection blocks lose their raw `items` (which may
// reference unpublished drafts or carry not-yet-public override copy)
// and gain `resolvedItems` containing only publicly visible entries.
export type PublicCollectionBlock = Omit<CollectionBlock, "items"> & {
  items: [];
  resolvedItems: Omit<ResolvedCollectionItem, "visible" | "missing" | "status" | "refId">[];
};

export async function resolveBlocksForPublic(
  blocks: LandingPageBlock[],
): Promise<(LandingPageBlock | PublicCollectionBlock)[]> {
  blocks = blocks.filter((block) => !block.hidden);
  const allItems = blocks.flatMap((b) => (b.type === "collection" ? b.items : []));
  if (allItems.length === 0 && !blocks.some((b) => b.type === "collection")) return blocks;
  const sources = await loadSources(allItems);
  return blocks.map((b) => {
    if (b.type !== "collection") return b;
    const resolvedItems = b.items
      .filter((it) => b.variant !== "insights" || it.kind === "post")
      .map((it) => resolveItem(it, sources))
      .filter((r) => r.visible)
      .map(({ visible: _v, missing: _m, status: _s, refId: _r, ...rest }) => rest);
    return { ...b, items: [] as [], resolvedItems };
  });
}

// Picker search across every linked kind (drafts included, so editors can
// pre-add upcoming items; they stay hidden until published).
export async function searchSources(
  q: string,
  kind: LinkedKind | "all",
  limit = 40,
): Promise<SourceSummary[]> {
  const kinds = kind === "all" ? LINKED_KINDS : [kind];
  const perKind = kind === "all" ? Math.max(8, Math.ceil(limit / 3)) : limit;
  const results = await Promise.all(
    kinds.map((k) => loaders[k]({ q: q || undefined, limit: perKind })),
  );
  return results.flat().slice(0, kind === "all" ? limit * 2 : limit);
}

// ---------------------------------------------------------------------------
// Item-side membership: which topic collections include a given item.
// ---------------------------------------------------------------------------

export interface MembershipRow {
  pageId: string;
  pageTitle: string;
  pageSlug: string;
  pageStatus: string;
  sectionKey: string;
  sectionHeading: string;
  member: boolean;
}

// Events and workshops are referenced through their collateral mirror.
export async function normalizeRef(
  kind: string,
  refId: string,
): Promise<{ kind: LinkedKind; refId: string } | null> {
  if (kind === "event" || kind === "workshop") {
    const row = await db.query.collateralTable.findFirst({
      where: and(eq(collateralTable.sourceId, `${kind}:${refId}`), isNull(collateralTable.deletedAt)),
    });
    return row ? { kind: "collateral", refId: row.id } : null;
  }
  if ((LINKED_KINDS as string[]).includes(kind) && UUID_RE.test(refId)) {
    return { kind: kind as LinkedKind, refId };
  }
  return null;
}

export async function listMembership(kind: LinkedKind, refId: string): Promise<MembershipRow[]> {
  const pages = await db
    .select()
    .from(landingPagesTable)
    .where(isNull(landingPagesTable.deletedAt))
    .orderBy(landingPagesTable.title);
  const out: MembershipRow[] = [];
  for (const page of pages) {
    for (const block of landingPageBlocks(page)) {
      if (block.type !== "collection") continue;
      if (block.variant === "insights" && kind !== "post") continue;
      out.push({
        pageId: page.id,
        pageTitle: page.title,
        pageSlug: page.slug,
        pageStatus: page.status,
        sectionKey: block.key,
        sectionHeading: block.heading?.trim() || "Untitled section",
        member: block.items.some((it) => it.kind === kind && it.refId === refId),
      });
    }
  }
  return out;
}

// Add (append to the end — manual order is preserved) or remove an item
// from one collection section. Returns the updated page, or null if the
// page / section doesn't exist.
export async function setMembership(
  pageId: string,
  sectionKey: string,
  kind: LinkedKind,
  refId: string,
  member: boolean,
): Promise<LandingPage | null> {
  const page = await db.query.landingPagesTable.findFirst({
    where: and(eq(landingPagesTable.id, pageId), isNull(landingPagesTable.deletedAt)),
  });
  if (!page) return null;
  const blocks = landingPageBlocks(page);
  let found = false;
  const next = blocks.map((b) => {
    if (b.type !== "collection" || b.key !== sectionKey) return b;
    if (b.variant === "insights" && kind !== "post") return b;
    found = true;
    const has = b.items.some((it) => it.kind === kind && it.refId === refId);
    if (member && !has) return { ...b, items: [...b.items, { kind, refId }] };
    if (!member && has) {
      return { ...b, items: b.items.filter((it) => !(it.kind === kind && it.refId === refId)) };
    }
    return b;
  });
  if (!found) return null;
  const [updated] = await db
    .update(landingPagesTable)
    .set({ blocks: next, updatedAt: new Date() })
    .where(eq(landingPagesTable.id, pageId))
    .returning();
  return updated;
}
