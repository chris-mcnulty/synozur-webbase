import {
  pgTable,
  uuid,
  text,
  jsonb,
  timestamp,
  boolean,
  integer,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import {
  artifactStatusEnum,
  collateralPillarEnum,
  type ArtifactStatus,
} from "./_artifactBase";
import { servicesTable, solutionsTable } from "./services";

// Composable, DB-backed landing pages (e.g. /ai-training).
//
// Each row is one URL claimable at the site root: `slug` becomes the path
// segment (no leading slash). Content is a typed array of "blocks" stored
// as JSON so editors can compose hero / rich-text / card-grid / cta / image
// / faq sections without code changes.
//
// Classification columns (`featured`, `featuredRank`, `pillar`, `serviceId`,
// `solutionId`, `active`, `unpublishedAt`, `sourceId`, `tags`) mirror the
// shared #98 artifact pattern so landing pages can participate in the same
// surfaces as posts, white papers, applications, etc. — featured carousel,
// /library, service/solution-filtered rails, and the polymorphic taxonomy
// (categories/tags) join via `entityType = 'landing_page'`.
export const landingPagesTable = pgTable(
  "landing_pages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    // Short editorial blurb used by carousel cards, library tiles, and
    // related-content rails when this page is surfaced outside its own URL.
    // Distinct from `seoDescription`, which is meta-only.
    subtitle: text("subtitle"),
    description: text("description").notNull().default(""),
    heroImage: text("hero_image").notNull().default(""),
    status: artifactStatusEnum("status").notNull().default("draft"),
    blocks: jsonb("blocks").notNull().default([]),
    seoTitle: text("seo_title"),
    seoDescription: text("seo_description"),
    seoCanonicalUrl: text("seo_canonical_url"),
    ogImageUrl: text("og_image_url"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    unpublishedAt: timestamp("unpublished_at", { withTimezone: true }),
    // Classification — same shape as other artifact types. Featured pages
    // participate in /api/collateral/featured (home carousel) and the
    // /library listings when synced into the collateral table.
    featured: boolean("featured").notNull().default(false),
    libraryListed: boolean("library_listed").notNull().default(false),
    featuredRank: integer("featured_rank"),
    pillar: collateralPillarEnum("pillar"),
    serviceId: uuid("service_id").references(() => servicesTable.id, {
      onDelete: "set null",
    }),
    solutionId: uuid("solution_id").references(() => solutionsTable.id, {
      onDelete: "set null",
    }),
    // Tags as a denormalised string array — mirrors `collateral.tags`. The
    // polymorphic `entity_tags` table is the authoritative join when an
    // editor manages tags via the shared taxonomy admin; this column is
    // kept in sync for carousel/library cards that read tags off the row.
    tags: jsonb("tags").$type<string[]>().notNull().default([]),
    // `active` is independent of `status` so an editor can temporarily
    // hide a published page from rails (e.g. event over) without losing
    // the publishedAt anchor or moving the row to archived.
    active: boolean("active").notNull().default(true),
    // Stable identifier for legacy / external sources (CSV imports, source
    // systems). Nullable; uniqueness only enforced when set.
    sourceId: text("source_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("landing_pages_slug_key").on(t.slug),
    uniqueIndex("landing_pages_source_id_key").on(t.sourceId),
    index("landing_pages_status_idx").on(t.status),
    index("landing_pages_featured_rank_idx").on(t.featured, t.featuredRank),
    index("landing_pages_pillar_idx").on(t.pillar),
    index("landing_pages_service_idx").on(t.serviceId),
    index("landing_pages_solution_idx").on(t.solutionId),
    index("landing_pages_published_at_idx").on(t.publishedAt),
  ],
);

export const landingPagesRelations = relations(landingPagesTable, ({ one }) => ({
  service: one(servicesTable, {
    fields: [landingPagesTable.serviceId],
    references: [servicesTable.id],
  }),
  solution: one(solutionsTable, {
    fields: [landingPagesTable.solutionId],
    references: [solutionsTable.id],
  }),
}));

export type LandingPage = typeof landingPagesTable.$inferSelect;
export type InsertLandingPage = typeof landingPagesTable.$inferInsert;

// Status values are inherited from the shared artifact enum so landing
// pages share the draft / scheduled / published / archived lifecycle with
// every other CMS type. Kept as a re-export so callers can `import { LANDING_PAGE_STATUSES }`
// without taking a direct dep on `_artifactBase.ts`.
export const LANDING_PAGE_STATUSES = [
  "draft",
  "scheduled",
  "published",
  "archived",
] as const;
export type LandingPageStatus = ArtifactStatus;

// ---------------------------------------------------------------------------
// Block payload shapes
//
// Blocks are stored as `{ type, ...fields }` in the `blocks` JSON array.
// Adding a new block type is a one-file change: add the discriminant +
// payload here, then teach the public renderer and admin editor about it.
// ---------------------------------------------------------------------------

export type LandingPageCTA = {
  label: string;
  href: string;
  variant?: "primary" | "secondary";
};

export type HeroBlock = {
  type: "hero";
  eyebrow?: string | null;
  title: string;
  subtitle?: string | null;
  theme?: "nebula" | "light" | null;
  // Optional header image rendered behind the hero copy (topic pages).
  imageUrl?: string | null;
};

export type RichTextBlock = {
  type: "richText";
  heading?: string | null;
  bodyHtml: string;
};

export type CardGridBlockCard = {
  code?: string | null;
  title: string;
  description?: string | null;
  level?: string | null;
  url?: string | null;
  source?: string | null;
};

// "standard" (default, absent on older rows): Code is a small mono label.
// "statistic": Code renders as a large highlighted figure (e.g. "73%").
export const CARD_GRID_STYLES = ["standard", "statistic"] as const;
export type CardGridStyle = (typeof CARD_GRID_STYLES)[number];

export type CardGridBlock = {
  type: "cardGrid";
  heading?: string | null;
  intro?: string | null;
  cardStyle?: CardGridStyle | null;
  cards: CardGridBlockCard[];
};

/** Photo reference shared by editorial blocks; focal values are 0–100 %. */
export type LandingPageBlockImage = {
  url: string;
  alt: string;
  focalX?: number | null;
  focalY?: number | null;
};

export type CtaBlock = {
  type: "cta";
  heading: string;
  body?: string | null;
  buttons: LandingPageCTA[];
  theme?: "nebula" | "light" | null;
  backgroundImage?: LandingPageBlockImage | null;
};

export type SplitHeroBlock = {
  type: "splitHero";
  eyebrow?: string | null;
  title: string;
  subtitle?: string | null;
  buttons: LandingPageCTA[];
  image: LandingPageBlockImage;
};

export type MediaTextBlock = {
  type: "mediaText";
  eyebrow?: string | null;
  heading: string;
  bodyHtml: string;
  image: LandingPageBlockImage;
  imageSide?: "left" | "right" | null;
  theme?: "dark" | "light" | "tint" | null;
  buttons?: LandingPageCTA[] | null;
};

export type GovernanceDiagramBlock = {
  type: "governanceDiagram";
  eyebrow?: string | null;
  heading: string;
  intro?: string | null;
  inputs: string[];
  steps: { title: string; description?: string | null }[];
  feedbackLabel: string;
  guardrailsLabel?: string | null;
  guardrails: string[];
  caption: string;
};

export type RolesEcosystemBlock = {
  type: "rolesEcosystem";
  eyebrow?: string | null;
  heading: string;
  intro?: string | null;
  centerLabel: string;
  centerDescription?: string | null;
  roles: { title: string; description?: string | null }[];
  caption: string;
};

export type MethodJourneyBlock = {
  type: "methodJourney";
  eyebrow?: string | null;
  heading: string;
  intro?: string | null;
  steps: { code?: string | null; title: string; description?: string | null }[];
  throughline?: string | null;
  theme?: "dark" | "light" | null;
};

export type ImageDividerBlock = {
  type: "imageDivider";
  image: LandingPageBlockImage;
  height?: "sm" | "md" | "lg" | null;
  caption?: string | null;
};

export type ImageBlock = {
  type: "image";
  url: string;
  alt?: string | null;
  caption?: string | null;
};

export type FaqBlock = {
  type: "faq";
  heading?: string | null;
  items: { q: string; a: string }[];
};

// Topic collections: a curated, manually ordered set of library items
// (or outside links) shown as a list, gallery, or cards. Linked items
// pull title / description / thumbnail from their source record at read
// time; the optional fields act as per-page overrides. Items whose source
// isn't publicly visible are hidden on the public page until published.
export const COLLECTION_ITEM_KINDS = [
  "post",
  "white_paper",
  "polaris_episode",
  "video",
  "case_study",
  "application",
  "model",
  // Any other Library row (events, workshops, webinars, trainings, …)
  // referenced by its collateral id.
  "collateral",
  "external",
] as const;
export type CollectionItemKind = (typeof COLLECTION_ITEM_KINDS)[number];

export const COLLECTION_LAYOUTS = ["list", "gallery", "cards"] as const;
export type CollectionLayout = (typeof COLLECTION_LAYOUTS)[number];

export type CollectionItem = {
  kind: CollectionItemKind;
  // Source record id (uuid, or collateral id). Null for external links.
  refId?: string | null;
  title?: string | null;
  description?: string | null;
  imageUrl?: string | null;
  // Required for external links; ignored for linked library items.
  url?: string | null;
  // Short label shown on the item, e.g. "White paper". Optional override.
  label?: string | null;
};

export type CollectionBlock = {
  type: "collection";
  variant?: "library" | "insights";
  viewAll?: { enabled: boolean; label?: string | null; url?: string | null } | null;
  // Stable id so item editors can add themselves to a specific section.
  key: string;
  heading?: string | null;
  intro?: string | null;
  layout: CollectionLayout;
  items: CollectionItem[];
};

export type LandingPageBlock = { hidden?: boolean } & (
  | HeroBlock
  | RichTextBlock
  | CardGridBlock
  | CtaBlock
  | ImageBlock
  | FaqBlock
  | CollectionBlock
  | SplitHeroBlock
  | MediaTextBlock
  | GovernanceDiagramBlock
  | RolesEcosystemBlock
  | MethodJourneyBlock
  | ImageDividerBlock);

export const LANDING_PAGE_BLOCK_TYPES = [
  "hero",
  "richText",
  "cardGrid",
  "cta",
  "image",
  "faq",
  "collection",
  "splitHero",
  "mediaText",
  "governanceDiagram",
  "rolesEcosystem",
  "methodJourney",
  "imageDivider",
] as const;
export type LandingPageBlockType = (typeof LANDING_PAGE_BLOCK_TYPES)[number];

export function isLandingPagePubliclyVisible(
  row: Pick<
    LandingPage,
    "status" | "deletedAt" | "publishedAt" | "unpublishedAt" | "active"
  >,
  now: Date = new Date(),
): boolean {
  if (row.deletedAt) return false;
  if (!row.active) return false;
  if (row.status !== "published") return false;
  if (row.publishedAt && row.publishedAt > now) return false;
  if (row.unpublishedAt && row.unpublishedAt <= now) return false;
  return true;
}

// Drizzle infers `blocks` as `unknown` because of `.default([])`. Callers
// almost always want the typed view; this cast helper keeps the call sites
// terse and gives one place to widen if we ever add a discriminator at the
// edges (zod parse, runtime validation).
export function landingPageBlocks(row: LandingPage): LandingPageBlock[] {
  return (row.blocks ?? []) as LandingPageBlock[];
}
