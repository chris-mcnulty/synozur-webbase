// Client wrapper for the DB-backed standalone landing pages
// (e.g. /ai-training). Mirrors the api-workshops / api-careers shape so
// it stays out of the giant `api.ts` object.

const BASE_PATH = (import.meta.env.BASE_URL || "/").replace(/\/$/, "");

function url(path: string): string {
  return `${BASE_PATH}/api${path}`;
}

export class LandingPagesApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "LandingPagesApiError";
    this.status = status;
  }
}

async function jsonFetch<T>(input: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(input, {
    credentials: "include",
    headers: {
      Accept: "application/json",
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    },
    ...init,
  });
  if (!res.ok) {
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      /* ignore */
    }
    const obj = body && typeof body === "object" ? (body as Record<string, unknown>) : null;
    const detail = obj && "error" in obj ? String(obj["error"]) : res.statusText;
    throw new LandingPagesApiError(`${res.status} ${detail}`, res.status);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

// ---------------------------------------------------------------------------
// Block payload shapes — kept in sync with lib/db/src/schema/landingPages.ts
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
  imageUrl?: string | null;
};

export type RichTextBlock = {
  type: "richText";
  heading?: string | null;
  bodyHtml: string;
};

export type CardGridCard = {
  code?: string | null;
  title: string;
  description?: string | null;
  level?: string | null;
  url?: string | null;
  source?: string | null;
};

// "standard" (default): Code is a small mono label. "statistic": Code is a
// large highlighted figure (e.g. "73%") with the title as its supporting line.
export const CARD_GRID_STYLES = ["standard", "statistic"] as const;
export type CardGridStyle = (typeof CARD_GRID_STYLES)[number];

export type CardGridBlock = {
  type: "cardGrid";
  heading?: string | null;
  intro?: string | null;
  cardStyle?: CardGridStyle | null;
  cards: CardGridCard[];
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

export type DiagramStep = { title: string; description?: string | null };

export type GovernanceDiagramBlock = {
  type: "governanceDiagram";
  eyebrow?: string | null;
  heading: string;
  intro?: string | null;
  inputs: string[];
  steps: DiagramStep[];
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
  roles: DiagramStep[];
  caption: string;
};

export type MethodJourneyStep = { code?: string | null; title: string; description?: string | null };

export type MethodJourneyBlock = {
  type: "methodJourney";
  eyebrow?: string | null;
  heading: string;
  intro?: string | null;
  steps: MethodJourneyStep[];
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

export type CollectionItemKind =
  | "post"
  | "white_paper"
  | "polaris_episode"
  | "video"
  | "case_study"
  | "application"
  | "model"
  | "collateral"
  | "external";
export type LinkedCollectionItemKind = Exclude<CollectionItemKind, "external">;

export type CollectionLayout = "list" | "gallery" | "cards";

export type CollectionItem = {
  kind: CollectionItemKind;
  refId?: string | null;
  title?: string | null;
  description?: string | null;
  imageUrl?: string | null;
  url?: string | null;
  label?: string | null;
};

// Resolved, display-ready item. The public endpoint returns only visible
// items (no visible/missing/status); the admin resolver returns all.
export type ResolvedCollectionItem = {
  kind: CollectionItemKind;
  refId?: string | null;
  title: string;
  description: string;
  imageUrl: string;
  url: string;
  external: boolean;
  typeLabel: string;
  visible?: boolean;
  missing?: boolean;
  status?: string;
};

export type CollectionBlock = {
  type: "collection";
  variant?: "library" | "insights";
  viewAll?: { enabled: boolean; label?: string | null; url?: string | null } | null;
  key: string;
  heading?: string | null;
  intro?: string | null;
  layout: CollectionLayout;
  items: CollectionItem[];
  // Present on the public payload only.
  resolvedItems?: ResolvedCollectionItem[];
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

export interface CollectionSourceSummary {
  kind: LinkedCollectionItemKind;
  id: string;
  title: string;
  description: string;
  imageUrl: string;
  url: string;
  external: boolean;
  typeLabel: string;
  visible: boolean;
  status: string;
}

export interface CollectionMembershipRow {
  pageId: string;
  pageTitle: string;
  pageSlug: string;
  pageStatus: string;
  sectionKey: string;
  sectionHeading: string;
  member: boolean;
}

// Lifecycle mirrors the shared `artifact_status` enum used by every other
// CMS type — same draft / scheduled / published / archived states the
// admin status dropdown exposes.
export type LandingPageStatus =
  | "draft"
  | "scheduled"
  | "published"
  | "archived";

export type LandingPagePillar =
  | "strategic"
  | "technology"
  | "experiences"
  | "gtm";

export interface LandingPageDto {
  id: string;
  slug: string;
  title: string;
  subtitle: string | null;
  description: string;
  heroImage: string;
  status: LandingPageStatus;
  blocks: LandingPageBlock[];
  seoTitle: string | null;
  seoDescription: string | null;
  seoCanonicalUrl: string | null;
  ogImageUrl: string | null;
  publishedAt: string | null;
  unpublishedAt: string | null;
  featured: boolean;
  libraryListed?: boolean;
  featuredRank: number | null;
  pillar: LandingPagePillar | null;
  serviceId: string | null;
  solutionId: string | null;
  tags: string[];
  active: boolean;
  sourceId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LandingPageInput {
  slug?: string | null;
  title: string;
  subtitle?: string | null;
  description?: string | null;
  heroImage?: string | null;
  status?: LandingPageStatus;
  blocks?: LandingPageBlock[];
  seoTitle?: string | null;
  seoDescription?: string | null;
  seoCanonicalUrl?: string | null;
  ogImageUrl?: string | null;
  unpublishedAt?: string | null;
  featured?: boolean;
  libraryListed?: boolean;
  featuredRank?: number | null;
  pillar?: LandingPagePillar | null;
  serviceId?: string | null;
  solutionId?: string | null;
  tags?: string[];
  active?: boolean;
  sourceId?: string | null;
}

// Wire format for a single landing-page export file. `format` + `version`
// pin the schema so we can evolve later without silently mis-parsing old
// files. The page payload mirrors `LandingPageInput` minus the optional
// "leave alone" semantics — every field is explicit.
export interface LandingPageExport {
  format: "synozur-landing-page";
  version: 1;
  exportedAt?: string;
  page: {
    slug: string;
    title: string;
    subtitle?: string | null;
    description?: string | null;
    heroImage?: string | null;
    status: LandingPageStatus;
    blocks: LandingPageBlock[];
    seoTitle: string | null;
    seoDescription: string | null;
    seoCanonicalUrl: string | null;
    ogImageUrl: string | null;
    // Classification fields are optional in the wire format so a v1 file
    // written before they existed still imports cleanly. Importers fall
    // back to column defaults when these are absent.
    unpublishedAt?: string | null;
    featured?: boolean;
    libraryListed?: boolean;
    featuredRank?: number | null;
    pillar?: LandingPagePillar | null;
    serviceId?: string | null;
    solutionId?: string | null;
    tags?: string[];
    active?: boolean;
    sourceId?: string | null;
  };
}

export interface LandingPageImportResult {
  mode: "created" | "updated";
  page: LandingPageDto;
}

// Signalled separately from the generic LandingPagesApiError because the
// admin UI needs to surface the existing row's metadata (status, updated
// timestamp) before the operator decides whether to force the overwrite.
export class LandingPageImportConflictError extends LandingPagesApiError {
  existing: LandingPageDto;
  constructor(existing: LandingPageDto, message: string) {
    super(message, 409);
    this.name = "LandingPageImportConflictError";
    this.existing = existing;
  }
}

// Thrown when the server's release preflight finds section types or bundled
// photos the running code release doesn't have. The message is already
// plain-language; the lists let the UI name exactly what's missing.
export class LandingPageImportNeedsReleaseError extends LandingPagesApiError {
  missingBlockTypes: string[];
  missingImages: string[];
  missingSettings: string[];
  constructor(
    message: string,
    missingBlockTypes: string[],
    missingImages: string[],
    missingSettings: string[] = [],
  ) {
    super(message, 422);
    this.name = "LandingPageImportNeedsReleaseError";
    this.missingBlockTypes = missingBlockTypes;
    this.missingImages = missingImages;
    this.missingSettings = missingSettings;
  }
}

// Admin path (relative to the admin router base) that opens the landing
// page editor pre-filled with the topic collection starter layout. When an
// item is given it's pre-added to the collection section.
export const TOPIC_COLLECTION_TEMPLATE_PARAM = "topic-collection";
export function newTopicCollectionPath(item?: {
  kind: LinkedCollectionItemKind;
  refId: string;
}): string {
  const params = new URLSearchParams({ template: TOPIC_COLLECTION_TEMPLATE_PARAM });
  if (item) {
    params.set("itemKind", item.kind);
    params.set("itemId", item.refId);
  }
  return `/site-config/landing-pages/new?${params.toString()}`;
}

export const topicCollectionsApi = {
  search: (q: string, kind: LinkedCollectionItemKind | "all" = "all") => {
    const params = new URLSearchParams({ q, kind });
    return jsonFetch<{ items: CollectionSourceSummary[] }>(
      url(`/cms/topic-collections/search?${params.toString()}`),
    );
  },
  resolve: (items: CollectionItem[]) =>
    jsonFetch<{ items: ResolvedCollectionItem[] }>(url("/cms/topic-collections/resolve"), {
      method: "POST",
      body: JSON.stringify({ items }),
    }),
  membership: (kind: string, refId: string) => {
    const params = new URLSearchParams({ kind, refId });
    return jsonFetch<{
      available: boolean;
      // Normalized reference to use as a collection item (events and
      // workshops map to their Library entry). Present when available.
      ref?: { kind: LinkedCollectionItemKind; refId: string };
      items: CollectionMembershipRow[];
    }>(
      url(`/cms/topic-collections/membership?${params.toString()}`),
    );
  },
  setMembership: (body: {
    kind: string;
    refId: string;
    pageId: string;
    sectionKey: string;
    member: boolean;
  }) =>
    jsonFetch<{ items: CollectionMembershipRow[] }>(url("/cms/topic-collections/membership"), {
      method: "PUT",
      body: JSON.stringify(body),
    }),
};

export const landingPagesApi = {
  getPublic: (slug: string) =>
    jsonFetch<LandingPageDto>(url(`/landing-pages/${encodeURIComponent(slug)}`)),
  listAdmin: (opts: { search?: string; status?: LandingPageStatus } = {}) => {
    const params = new URLSearchParams();
    if (opts.search) params.set("search", opts.search);
    if (opts.status) params.set("status", opts.status);
    const q = params.toString();
    return jsonFetch<{ items: LandingPageDto[] }>(
      url(`/cms/landing-pages${q ? `?${q}` : ""}`),
    );
  },
  getAdmin: (id: string) =>
    jsonFetch<LandingPageDto>(url(`/cms/landing-pages/${encodeURIComponent(id)}`)),
  create: (body: LandingPageInput) =>
    jsonFetch<LandingPageDto>(url("/cms/landing-pages"), {
      method: "POST",
      body: JSON.stringify(body),
    }),
  update: (id: string, body: Partial<LandingPageInput>) =>
    jsonFetch<LandingPageDto>(url(`/cms/landing-pages/${encodeURIComponent(id)}`), {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  remove: (id: string) =>
    jsonFetch<void>(url(`/cms/landing-pages/${encodeURIComponent(id)}`), {
      method: "DELETE",
    }),
  // Returns the parsed JSON body (not a Blob) so callers can both download
  // it and inspect the payload. The server also sets a
  // Content-Disposition header, but we drive the download from the client
  // because that lets us share the same endpoint for "view" workflows.
  exportPage: async (id: string): Promise<LandingPageExport> => {
    const res = await fetch(url(`/cms/landing-pages/${encodeURIComponent(id)}/export`), {
      credentials: "include",
      headers: { Accept: "application/json" },
    });
    if (!res.ok) {
      throw new LandingPagesApiError(`${res.status} ${res.statusText}`, res.status);
    }
    return (await res.json()) as LandingPageExport;
  },
  // Handled outside `jsonFetch` because the 409 path returns the existing
  // row inline, and the admin UI needs that body to render a confirm
  // dialog. Other failure modes fall through to the generic error class.
  importPage: async (
    payload: LandingPageExport,
    opts: { force?: boolean } = {},
  ): Promise<LandingPageImportResult> => {
    const res = await fetch(url("/cms/landing-pages/import"), {
      method: "POST",
      credentials: "include",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, force: opts.force === true }),
    });
    if (res.ok) return (await res.json()) as LandingPageImportResult;
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      /* ignore */
    }
    const obj = body && typeof body === "object" ? (body as Record<string, unknown>) : null;
    const detail = obj && "error" in obj ? String(obj["error"]) : res.statusText;
    if (
      res.status === 409 &&
      obj &&
      "existing" in obj &&
      obj["existing"] &&
      typeof obj["existing"] === "object"
    ) {
      throw new LandingPageImportConflictError(
        obj["existing"] as LandingPageDto,
        `${res.status} ${detail}`,
      );
    }
    if (obj && obj["code"] === "NEEDS_NEWER_RELEASE") {
      const strings = (v: unknown) =>
        Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
      throw new LandingPageImportNeedsReleaseError(
        detail,
        strings(obj["missingBlockTypes"]),
        strings(obj["missingImages"]),
        strings(obj["missingSettings"]),
      );
    }
    throw new LandingPagesApiError(`${res.status} ${detail}`, res.status);
  },
};
