import { boardIsPublic, boardRoster } from "./board";
/**
 * Shared OG (Open Graph) data resolver.
 *
 * Looks up per-page title / description / image from the DB for any
 * front-end path and returns a typed OgData record.  Used by:
 *   - socialBotRenderer middleware (returns full HTML directly)
 *   - GET /api/og endpoint (returns HTML to be fetched by the SPA server)
 */

import { and, eq, isNull } from "drizzle-orm";
import { OG_TEMPLATE_VERSION } from "./ogImageRenderer";
import {
  db,
  postsTable,
  eventsTable,
  servicesTable,
  solutionsTable,
  caseStudiesTable,
  applicationsTable,
  modelsTable,
  workshopsTable,
  collateralTable,
  teamMembersTable,
  whitePapersTable,
  mediaTable,
  siteSettingsTable,
  polarisEpisodesTable,
  landingPagesTable,
  isLandingPagePubliclyVisible,
  assetsTable,
  contentParentPagesTable,
  faqCategoriesTable,
  faqItemsTable,
  jobPostingsTable,
  bookingsTable,
} from "@workspace/db";
import { siteOrigin } from "./siteOrigin";
import { bookingOgTitle } from "./bookingOgTitle";

// ─── Public constants ─────────────────────────────────────────────────────────

export const SITE_NAME = "The Synozur Alliance";
export const DEFAULT_DESCRIPTION =
  "Strategy, AI, and Microsoft 365 advisory from The Synozur Alliance — practical guidance for leaders shaping the modern workplace.";
export const DEFAULT_IMAGE_PATH = "/opengraph.jpg";

// ─── Static page OG registry ───────────────────────────────────────────────────

/**
 * Hardcoded SPA routes that are NOT DB-driven landing pages. Social crawlers
 * and search engines don't run JS, so they never see the per-page `<Meta>`
 * these pages render client-side. Mirror that copy here so the server-side OG
 * resolver returns page-specific title/description/image for crawlers.
 *
 * Keep each entry in sync with the corresponding page's `<Meta>` in
 * `artifacts/synozur/src/pages/*` (the source of truth). Titles here are the
 * FULL document title a crawler should see:
 *   - Pages that render `<Meta rawTitle ...>` already bake the site name into
 *     their title, so it's copied verbatim (e.g. /sprint, /proof, /, /home-b).
 *   - Pages that omit `rawTitle` let the client append " | The Synozur
 *     Alliance" at runtime; since crawlers never run that JS, the suffix is
 *     baked in here (e.g. "Our Story | The Synozur Alliance").
 *
 * The drift guard in `ogResolver.staticPages.test.ts` parses each page's
 * `<Meta>` and recomputes the expected title/description/image, so any change
 * on either side fails the build. That test also enforces that every
 * hand-coded page rendering `<Meta>` is either registered here or explicitly
 * excluded with a reason — so a newly added static page can't silently ship
 * generic previews.
 */
interface StaticPageOg {
  title: string;
  description: string;
  /** Root-relative or absolute image path, matching the page's `<Meta image>`. */
  image: string;
}

export const STATIC_PAGE_OG: Record<string, StaticPageOg> = {
  // Homepage (Home B is the permanent `/` homepage; /home-b is its alias).
  "/": {
    title: "AI-First Operating Model for CEOs & Boards | Synozur Alliance",
    description:
      "Synozur is the AI-native advisory firm for founder-led and PE-backed CEOs. We redesign your operating model for an AI-first world — with measurable outcomes.",
    image: "/og/og-home.jpg",
  },
  "/home-b": {
    title: "AI-First Operating Model for CEOs & Boards | Synozur Alliance",
    description:
      "Synozur is the AI-native advisory firm for founder-led and PE-backed CEOs. We redesign your operating model for an AI-first world — with measurable outcomes.",
    image: "/og/og-home.jpg",
  },
  "/sprint": {
    title: "The AI & North Star Sprint — The Synozur Alliance",
    description:
      "A structured executive engagement that turns ambiguity into aligned decisions, a practical AI-first roadmap, and measurable next steps — in 4 to 6 weeks.",
    image: "/og/og-sprint.jpg",
  },
  "/proof": {
    title: "Proof — Outcomes We Can Prove — The Synozur Alliance",
    description:
      "Anchor cases in Before / After / Impact form — from a Microsoft engagement to AI transformation in private equity. Measurable outcomes, not promises.",
    image: "/og/og-proof.jpg",
  },
  "/fit": {
    title: "Is the Sprint Right for You? — The Synozur Alliance",
    description:
      "The AI & North Star Sprint is most effective when leadership teams are ready to align on what matters. See where it creates the most value — and where it may not fit.",
    image: "/og/og-fit.jpg",
  },
  "/book": {
    title: "Book the Conversation — The Synozur Alliance",
    description:
      "Schedule a focused working conversation to understand your current context, where alignment may be breaking down, and whether the AI & North Star Sprint is the right next step.",
    image: "/og/og-book.jpg",
  },
  // Company / legal / utility pages — single-segment, hand-coded <Meta> with
  // no rawTitle, so the " | The Synozur Alliance" suffix is baked in here.
  "/about": {
    title: "Our Story | The Synozur Alliance",
    description:
      "Synozur, named for the North Star, guides organizations through the complexities of strategic transformation with decades of global advisory experience.",
    image: DEFAULT_IMAGE_PATH,
  },
  "/clients": {
    title: "Our Clients | The Synozur Alliance",
    description:
      "Synozur partners with global enterprises and breakout growth companies. With years of experience working with global customers across various industries, we have the insights to tackle complex challenges and drive meaningful change.",
    image: DEFAULT_IMAGE_PATH,
  },
  "/partners": {
    title: "Partners | The Synozur Alliance",
    description:
      "Synozur adopts a strategic and transparent approach to partnerships by maintaining regular communication and leveraging continuous improvement practices.",
    image: DEFAULT_IMAGE_PATH,
  },
  "/contact": {
    title: "Contact | The Synozur Alliance",
    description:
      "Tell us where you are headed. We will tell you where Synozur can help.",
    image: DEFAULT_IMAGE_PATH,
  },
  "/team": {
    title: "Team | The Synozur Alliance",
    description:
      "The leaders behind The Synozur Alliance — partners drawn from across the Fortune 500.",
    image: DEFAULT_IMAGE_PATH,
  },
  "/privacy": {
    title: "Privacy Policy | The Synozur Alliance",
    description:
      "How The Synozur Alliance collects, uses, and protects personal information, including cookies and analytics used on synozur.com.",
    image: DEFAULT_IMAGE_PATH,
  },
  "/terms": {
    title: "Terms of Service | The Synozur Alliance",
    description:
      "Terms of Service for The Synozur Alliance LLC, governing access to synozur.com, free public tools, and commercial software subscriptions.",
    image: DEFAULT_IMAGE_PATH,
  },
  "/trust": {
    title: "Trust & Security | The Synozur Alliance",
    description:
      "How The Synozur Alliance protects your data: identity and access, encryption, tenant isolation, responsible AI, and our approach to privacy and compliance.",
    image: DEFAULT_IMAGE_PATH,
  },
  "/join": {
    title: "Join The Feed | The Synozur Alliance",
    description:
      "Subscribe to The Feed — Synozur's newsletter on strategy, technology transformation, and the ideas shaping modern enterprise.",
    image: DEFAULT_IMAGE_PATH,
  },
  "/careers": {
    title: "Careers at Synozur | The Synozur Alliance",
    description:
      "Join the transformation team. We guide organizations through change rooted in people, powered by technology, and driven by purpose.",
    image: DEFAULT_IMAGE_PATH,
  },
  "/resources": {
    title: "Resources",
    description:
      "Insights blog, events, podcast, webinars, workshops, frameworks, and case studies from Synozur — everything you need to lead an AI-first organization.",
    image: DEFAULT_IMAGE_PATH,
  },
  "/polaris": {
    title: "Polaris Podcast | The Synozur Alliance",
    description:
      "Polaris Pathways, our podcast, charts the course for business, leadership and technology transformation. You can also find us on Apple, Spotify, Amazon, or wherever you get your favorite podcasts.",
    image: DEFAULT_IMAGE_PATH,
  },
  "/events": {
    title: "Events | The Synozur Alliance",
    description:
      "Join The Synozur Alliance at upcoming conferences, webinars, and community gatherings — or browse highlights from our past events.",
    image: DEFAULT_IMAGE_PATH,
  },
  "/faq": {
    title: "Frequently Asked Questions | The Synozur Alliance",
    description:
      "Answers to the questions we hear most often about working with The Synozur Alliance — engagements, services, AI, Microsoft 365, and more.",
    image: DEFAULT_IMAGE_PATH,
  },
  "/start": {
    title: "Get Started | The Synozur Alliance",
    description:
      "Book time with The Synozur Alliance — general intros, offer-specific calendars, and conference windows.",
    image: DEFAULT_IMAGE_PATH,
  },
  // Multi-segment hand-coded routes that the single-segment key would miss.
  // These are not DB-driven — the copy is baked into the page component and
  // must stay in sync with the corresponding <Meta> in the page source (the
  // drift guard in ogResolver.staticPages.test.ts enforces this).
  "/services-overview/default": {
    title: "Solutions Overview | The Synozur Alliance",
    description:
      "Three flagship solutions — AI Strategy & Design, GTM Strategy & Execution, and Company OS — plus a consulting bench that composes around your situation.",
    image: "/opengraph.jpg",
  },
  "/start/brief": {
    title: "Send a brief | The Synozur Alliance",
    description:
      "Tell us where you are headed. A partner will read your intake personally and respond within two business days.",
    image: DEFAULT_IMAGE_PATH,
  },
};

// ─── Types ────────────────────────────────────────────────────────────────────

export interface OgData {
  title: string;
  description: string;
  image: string;
  ogType: "website" | "article";
  url: string;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

export function htmlEscape(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function absUrl(raw: string | null | undefined, origin: string): string | null {
  if (!raw) return null;
  if (raw.startsWith("http://") || raw.startsWith("https://")) return raw;
  return `${origin}${raw.startsWith("/") ? "" : "/"}${raw}`;
}

// Target width for OG share images. 1200px is the long edge most social
// platforms recommend (LinkedIn/Twitter render 1200×630). The storage
// route caps at 2048 and never enlarges, so smaller originals pass through
// untouched.
const OG_IMAGE_WIDTH = 1200;

// Storage paths the api-server can resize on the fly (the routes that flow
// through sharp). Mirrors `RESIZABLE_PATH_RE` in the synozur frontend's
// `lib/media-url.ts`. External hosts and static `/images/...` paths are
// excluded — appending `?w=`/`?fmt=` to them would be ignored at best.
const RESIZABLE_STORAGE_RE = /\/api\/storage\/(?:public-)?objects\//i;

/**
 * Point an OG image at a resized JPEG variant when it's a storage-backed
 * image the server can resize. The full-size original of a hero photo can
 * exceed LinkedIn's ~5 MB cap (and is wasteful for every unfurl); a 1200px
 * JPEG is typically a few hundred KB and renders reliably across LinkedIn,
 * Teams, Slack, and Twitter. URLs the server can't resize (external hosts,
 * the dynamic `/api/og/image` card, static assets) are returned unchanged.
 */
function ogImageVariant(url: string | null, origin: string): string | null {
  if (!url) return null;
  // Only rewrite our own storage URLs the api-server can actually resize.
  // An external absolute URL (even one that happens to contain the storage
  // path) is left untouched, matching the contract above. Every caller
  // resolves through `absUrl`/`${origin}...` first, so same-origin URLs are
  // the ones we built and can serve resized.
  if (!url.startsWith(origin) || !RESIZABLE_STORAGE_RE.test(url)) return url;
  try {
    const u = new URL(url);
    u.searchParams.set("w", String(OG_IMAGE_WIDTH));
    u.searchParams.set("fmt", "jpeg");
    return u.toString();
  } catch {
    const sep = url.includes("?") ? "&" : "?";
    return `${url}${sep}w=${OG_IMAGE_WIDTH}&fmt=jpeg`;
  }
}

/**
 * Build the dynamic-OG-image URL for an artifact (#161). Encodes two
 * cache-busting params so upstream caches (LinkedIn, Slack, browsers,
 * CDNs that honour `Cache-Control: immutable`) refetch when either
 * signal changes:
 *   - `v` — the row's `updated_at` epoch (per-row content bump).
 *   - `t` — `OG_TEMPLATE_VERSION` (global renderer-template bump).
 *
 * Crawlers can safely treat the URL as immutable for as long as the
 * artifact hasn't changed and the template version hasn't been bumped.
 */
export function dynamicOgImageUrl(
  kind:
    | "insight"
    | "case-study"
    | "white-paper"
    | "polaris"
    | "landing-page"
    | "service"
    | "solution"
    | "application"
    | "model"
    | "workshop"
    | "collateral",
  id: string,
  lastModified: Date | null | undefined,
  origin: string,
): string {
  const v = lastModified ? lastModified.getTime() : 0;
  return `${origin}/api/og/image?kind=${kind}&id=${encodeURIComponent(id)}&v=${v}&t=${OG_TEMPLATE_VERSION}`;
}

async function resolveMediaUrl(
  mediaId: string | null | undefined,
  origin: string,
): Promise<string | null> {
  if (!mediaId) return null;
  try {
    const [media] = await db
      .select({ publicUrl: mediaTable.publicUrl, storageKey: mediaTable.storageKey })
      .from(mediaTable)
      .where(eq(mediaTable.id, mediaId))
      .limit(1);
    if (!media) return null;
    if (media.publicUrl)
      return ogImageVariant(absUrl(media.publicUrl, origin), origin);
    if (media.storageKey)
      return ogImageVariant(`${origin}/api/storage${media.storageKey}`, origin);
    return null;
  } catch {
    return null;
  }
}

// Mirrors `imageUrlFor()` in `artifacts/api-server/src/routes/siteSettings.ts`
// for the legacy integer-id `assets` table. Resolves to the same
// `/api/storage/<storageKey>` URL the admin UI surfaces in the picker so
// the bot middleware sees the same image the editor configured. Drop
// alongside the legacy `assets` table when BACKLOG.md "Asset Library
// consolidation" §3 lands.
async function resolveAssetUrl(
  assetId: number | null | undefined,
  origin: string,
): Promise<string | null> {
  if (assetId == null) return null;
  try {
    const [asset] = await db
      .select({ storageKey: assetsTable.storageKey })
      .from(assetsTable)
      .where(eq(assetsTable.id, assetId))
      .limit(1);
    if (!asset?.storageKey) return null;
    return ogImageVariant(`${origin}/api/storage${asset.storageKey}`, origin);
  } catch {
    return null;
  }
}

interface SiteDefaults {
  description: string;
  image: string;
}

async function loadSiteDefaults(origin: string): Promise<SiteDefaults> {
  try {
    const [row] = await db
      .select({
        seoDefaultDescription: siteSettingsTable.seoDefaultDescription,
        seoDefaultOgImageMediaId: siteSettingsTable.seoDefaultOgImageMediaId,
        seoDefaultOgImageAssetId: siteSettingsTable.seoDefaultOgImageAssetId,
      })
      .from(siteSettingsTable)
      .limit(1);
    const description = row?.seoDefaultDescription ?? DEFAULT_DESCRIPTION;
    // Mirrors the "prefer media, fall back to asset" precedence in
    // `routes/siteSettings.ts:resolveImageUrls()`. New writes flow through
    // `seoDefaultOgImageMediaId` (UUID → mediaTable), but the legacy
    // `seoDefaultOgImageAssetId` (integer → assetsTable) is still
    // populated until BACKLOG.md "Asset Library consolidation" §3 drops
    // the assets table — so production environments that configured the
    // default OG image before the media migration still resolve correctly.
    const configured =
      (await resolveMediaUrl(row?.seoDefaultOgImageMediaId, origin)) ??
      (await resolveAssetUrl(row?.seoDefaultOgImageAssetId, origin));
    return {
      description,
      image:
        configured ??
        absUrl(DEFAULT_IMAGE_PATH, origin) ??
        `${origin}${DEFAULT_IMAGE_PATH}`,
    };
  } catch {
    return {
      description: DEFAULT_DESCRIPTION,
      image: `${origin}${DEFAULT_IMAGE_PATH}`,
    };
  }
}

// ─── Core resolver ────────────────────────────────────────────────────────────

/**
 * Resolve OG metadata for the given frontend pathname.
 * Falls back gracefully to site defaults on missing content or DB errors.
 */
export async function resolveOgData(pathname: string): Promise<OgData> {
  const origin = siteOrigin();
  const defaults = await loadSiteDefaults(origin);

  const fallback: OgData = {
    title: SITE_NAME,
    description: defaults.description,
    image: defaults.image,
    ogType: "website",
    url: `${origin}${pathname}`,
  };

  const clean = pathname.replace(/\/+$/, "") || "/";
  if (/^\/board(?:\/|$)/i.test(clean)) {
    // This resolver is also used by unauthenticated exports and social tools.
    // Never accept an admin-preview override here.
    if (!await boardIsPublic()) return { ...fallback, title: "Not found", description: "Page not found." };
    const slug = clean.split("/")[2];
    const person = slug ? (await boardRoster()).find(p => p.slug === decodeURIComponent(slug)) : null;
    if (slug && !person) return { ...fallback, title: "Not found", description: "Page not found." };
    return {
      ...fallback,
      title: person ? `${person.name} — Board of Advisors | ${SITE_NAME}` : `Board of Advisors | ${SITE_NAME}`,
      description: person ? (person.shortDescription || `${person.name} — Board of Advisors.`).replace(/<[^>]*>/g, "").slice(0, 300) : "Meet the Board of Advisors of The Synozur Alliance.",
      image: ogImageVariant(absUrl(person?.imageUrl, origin), origin) ?? fallback.image,
      ogType: person ? "article" : "website",
    };
  }
  const parts = clean.replace(/^\//, "").split("/");
  const section = parts[0] ?? "";
  const slug = parts[1] ?? "";

  // Hardcoded SPA routes (not DB landing pages) — return their known
  // per-page OG data so crawlers see real title/description/image instead
  // of the generic site default. The registry now covers both single-segment
  // paths (e.g. "/about") and multi-segment paths (e.g. "/services-overview/default",
  // "/start/brief") that the earlier `!slug` guard would have missed.
  const staticOg = STATIC_PAGE_OG[clean];
  if (staticOg) {
    // #345 — Admin override for single-segment hand-coded pages only. A
    // `content_parent_pages` row whose slug matches the path segment
    // (e.g. "sprint" for /sprint) lets marketing swap the share image /
    // SEO copy from the admin "List page copy" screen without a deploy.
    // Multi-segment static paths (no corresponding list-page-copy row) skip
    // this lookup entirely. Empty/null fields (and inactive or missing rows)
    // fall back to the hardcoded STATIC_PAGE_OG defaults, so this is purely
    // additive.
    let override: {
      seoTitle: string | null;
      seoDescription: string | null;
      ogImage: string | null;
    } | undefined;
    if (section && !slug) {
      try {
        const [row] = await db
          .select({
            seoTitle: contentParentPagesTable.seoTitle,
            seoDescription: contentParentPagesTable.seoDescription,
            ogImage: contentParentPagesTable.ogImage,
          })
          .from(contentParentPagesTable)
          .where(
            and(
              eq(contentParentPagesTable.slug, section),
              eq(contentParentPagesTable.active, true),
            ),
          )
          .limit(1);
        override = row;
      } catch {
        // DB error — serve the static defaults.
      }
    }
    const overrideImage = override?.ogImage?.trim() || null;
    return {
      ...fallback,
      title: override?.seoTitle?.trim() || staticOg.title,
      description: override?.seoDescription?.trim() || staticOg.description,
      image:
        ogImageVariant(absUrl(overrideImage ?? staticOg.image, origin), origin) ??
        fallback.image,
      ogType: "website",
    };
  }

  // Single-segment path (no sub-slug) — landing pages live at /:slug.
  // All other registered routes have two segments (e.g. /insights/:slug),
  // so if slug is empty but section is non-empty we try the landing pages
  // table before falling back to site defaults.
  if (!slug) {
    if (section) {
      try {
        const [row] = await db
          .select({
            id: landingPagesTable.id,
            title: landingPagesTable.title,
            seoTitle: landingPagesTable.seoTitle,
            seoDescription: landingPagesTable.seoDescription,
            seoCanonicalUrl: landingPagesTable.seoCanonicalUrl,
            ogImageUrl: landingPagesTable.ogImageUrl,
            heroImage: landingPagesTable.heroImage,
            status: landingPagesTable.status,
            active: landingPagesTable.active,
            deletedAt: landingPagesTable.deletedAt,
            publishedAt: landingPagesTable.publishedAt,
            unpublishedAt: landingPagesTable.unpublishedAt,
            updatedAt: landingPagesTable.updatedAt,
          })
          .from(landingPagesTable)
          .where(
            and(
              eq(landingPagesTable.slug, section.toLowerCase()),
              eq(landingPagesTable.status, "published"),
              isNull(landingPagesTable.deletedAt),
            ),
          )
          .limit(1);
        if (row && isLandingPagePubliclyVisible(row)) {
          const editorImage =
            (row.ogImageUrl && row.ogImageUrl.trim()) ||
            (row.heroImage && row.heroImage.trim()) ||
            null;
          const canonical = row.seoCanonicalUrl?.trim()
            ? absUrl(row.seoCanonicalUrl.trim(), origin) ?? fallback.url
            : fallback.url;
          return {
            ...fallback,
            url: canonical,
            title: row.seoTitle || row.title,
            description: row.seoDescription || defaults.description,
            image:
              ogImageVariant(absUrl(editorImage, origin), origin) ??
              dynamicOgImageUrl("landing-page", row.id, row.updatedAt, origin),
            ogType: "website",
          };
        }
      } catch {
        // DB error — fall through to list-page-copy check.
      }

      // DB-driven list pages (/case-studies, /applications, /models, etc.)
      // store their seoTitle/seoDescription/ogImage in content_parent_pages
      // (the "List page copy" admin screen).  Social crawlers never run JS,
      // so if this table has a row for the section slug we return it; otherwise
      // we fall back to site defaults.  This is a primary resolution for these
      // pages — not an override — so it runs after the landing-pages check
      // (landing pages take precedence when slugs collide, which shouldn't
      // happen in practice).
      try {
        const [listRow] = await db
          .select({
            seoTitle: contentParentPagesTable.seoTitle,
            seoDescription: contentParentPagesTable.seoDescription,
            ogImage: contentParentPagesTable.ogImage,
          })
          .from(contentParentPagesTable)
          .where(
            and(
              eq(contentParentPagesTable.slug, section),
              eq(contentParentPagesTable.active, true),
            ),
          )
          .limit(1);
        if (listRow && (listRow.seoTitle || listRow.seoDescription || listRow.ogImage)) {
          const ogImageResolved = listRow.ogImage?.trim() || null;
          return {
            ...fallback,
            title: listRow.seoTitle?.trim() || fallback.title,
            description: listRow.seoDescription?.trim() || fallback.description,
            image:
              ogImageVariant(absUrl(ogImageResolved, origin), origin) ?? fallback.image,
            ogType: "website",
          };
        }
      } catch {
        // DB error — fall through to site defaults.
      }
    }
    return fallback;
  }

  // Three-segment paths: /faq/:category/:item and /careers/jobs/:slug.
  const leaf = parts[2] ?? "";
  if (leaf) {
    try {
      if (section === "faq") {
        const [cat] = await db
          .select({ id: faqCategoriesTable.id, name: faqCategoriesTable.name })
          .from(faqCategoriesTable)
          .where(
            and(eq(faqCategoriesTable.slug, slug), isNull(faqCategoriesTable.deletedAt)),
          )
          .limit(1);
        if (cat) {
          const [item] = await db
            .select({
              question: faqItemsTable.question,
              seoTitle: faqItemsTable.seoTitle,
              seoDescription: faqItemsTable.seoDescription,
            })
            .from(faqItemsTable)
            .where(
              and(
                eq(faqItemsTable.categoryId, cat.id),
                eq(faqItemsTable.slug, leaf),
                isNull(faqItemsTable.deletedAt),
              ),
            )
            .limit(1);
          if (item) {
            // Canonical consolidation: item pages point to their category page.
            // The og:url / <link rel="canonical"> both use the category URL so
            // crawlers and social platforms attribute signals to the category,
            // not the thin single-question page.
            const categoryUrl = `${origin}/faq/${slug}`;
            return {
              ...fallback,
              title:
                item.seoTitle ||
                `${item.question} | ${cat.name} | The Synozur Alliance`,
              description: item.seoDescription || defaults.description,
              url: categoryUrl,
            };
          }
        }
      }
      if (section === "careers" && slug === "jobs") {
        const [job] = await db
          .select({
            title: jobPostingsTable.title,
            description: jobPostingsTable.description,
          })
          .from(jobPostingsTable)
          .where(
            and(
              eq(jobPostingsTable.slug, leaf),
              eq(jobPostingsTable.status, "published"),
            ),
          )
          .limit(1);
        if (job) {
          return {
            ...fallback,
            title: `${job.title} | Careers at Synozur`,
            description:
              (job.description ?? "").slice(0, 200).trim() || defaults.description,
          };
        }
      }
    } catch {
      // DB error — fall through to site defaults.
    }
    return fallback;
  }

  try {
    switch (section) {
      case "insights": {
        const [post] = await db
          .select({
            id: postsTable.id,
            title: postsTable.title,
            seoTitle: postsTable.seoTitle,
            excerpt: postsTable.excerpt,
            seoDescription: postsTable.seoDescription,
            ogImageId: postsTable.ogImageId,
            heroImageId: postsTable.heroImageId,
            updatedAt: postsTable.updatedAt,
          })
          .from(postsTable)
          .where(and(eq(postsTable.slug, slug), isNull(postsTable.deletedAt)))
          .limit(1);
        if (!post) break;
        const imgId = post.ogImageId ?? post.heroImageId;
        const img = await resolveMediaUrl(imgId, origin);
        return {
          title: post.seoTitle || post.title,
          description: post.seoDescription || post.excerpt || defaults.description,
          image:
            img ??
            dynamicOgImageUrl("insight", post.id, post.updatedAt, origin),
          ogType: "article",
          url: fallback.url,
        };
      }

      case "services": {
        const [row] = await db
          .select({
            id: servicesTable.id,
            title: servicesTable.title,
            seoTitle: servicesTable.seoTitle,
            seoDescription: servicesTable.seoDescription,
            updatedAt: servicesTable.updatedAt,
          })
          .from(servicesTable)
          .where(and(eq(servicesTable.slug, slug), isNull(servicesTable.deletedAt)))
          .limit(1);
        if (!row) break;
        return {
          ...fallback,
          title: row.seoTitle || row.title,
          description: row.seoDescription || defaults.description,
          image: dynamicOgImageUrl("service", row.id, row.updatedAt, origin),
        };
      }

      // /services-overview/:slug renders the same service data as /services/:slug
      // (PillarOverview component), so we resolve by looking up the service row
      // just like the "services" case. /services-overview/default is covered by
      // the STATIC_PAGE_OG registry above and never reaches this branch.
      case "services-overview": {
        const [row] = await db
          .select({
            id: servicesTable.id,
            title: servicesTable.title,
            seoTitle: servicesTable.seoTitle,
            seoDescription: servicesTable.seoDescription,
            updatedAt: servicesTable.updatedAt,
          })
          .from(servicesTable)
          .where(and(eq(servicesTable.slug, slug), isNull(servicesTable.deletedAt)))
          .limit(1);
        if (!row) break;
        return {
          ...fallback,
          title: row.seoTitle || row.title,
          description: row.seoDescription || defaults.description,
          image: dynamicOgImageUrl("service", row.id, row.updatedAt, origin),
        };
      }

      case "solutions": {
        const [row] = await db
          .select({
            id: solutionsTable.id,
            title: solutionsTable.title,
            seoTitle: solutionsTable.seoTitle,
            seoDescription: solutionsTable.seoDescription,
            updatedAt: solutionsTable.updatedAt,
          })
          .from(solutionsTable)
          .where(and(eq(solutionsTable.slug, slug), isNull(solutionsTable.deletedAt)))
          .limit(1);
        if (!row) break;
        return {
          ...fallback,
          title: row.seoTitle || row.title,
          description: row.seoDescription || defaults.description,
          image: dynamicOgImageUrl("solution", row.id, row.updatedAt, origin),
        };
      }

      case "case-studies": {
        const [row] = await db
          .select({
            id: caseStudiesTable.id,
            headline: caseStudiesTable.headline,
            summary: caseStudiesTable.summary,
            heroImage: caseStudiesTable.heroImage,
            ogImage: caseStudiesTable.ogImage,
            updatedAt: caseStudiesTable.updatedAt,
          })
          .from(caseStudiesTable)
          .where(and(eq(caseStudiesTable.slug, slug), isNull(caseStudiesTable.deletedAt)))
          .limit(1);
        if (!row) break;
        const editorImage =
          (row.ogImage && row.ogImage.trim()) || (row.heroImage && row.heroImage.trim()) || null;
        return {
          ...fallback,
          title: row.headline || SITE_NAME,
          description: row.summary || defaults.description,
          image:
            ogImageVariant(absUrl(editorImage, origin), origin) ??
            dynamicOgImageUrl("case-study", row.id, row.updatedAt, origin),
          ogType: "article",
        };
      }

      case "applications": {
        const [row] = await db
          .select({
            id: applicationsTable.id,
            name: applicationsTable.name,
            title: applicationsTable.title,
            seoTitle: applicationsTable.seoTitle,
            seoDescription: applicationsTable.seoDescription,
            shortSummary: applicationsTable.shortSummary,
            screenshot: applicationsTable.screenshot,
            ogImage: applicationsTable.ogImage,
            updatedAt: applicationsTable.updatedAt,
          })
          .from(applicationsTable)
          .where(and(eq(applicationsTable.slug, slug), isNull(applicationsTable.deletedAt)))
          .limit(1);
        if (!row) break;
        const editorImage =
          (row.ogImage && row.ogImage.trim()) ||
          (row.screenshot && row.screenshot.trim()) ||
          null;
        return {
          ...fallback,
          title: row.seoTitle || row.name || row.title || SITE_NAME,
          description:
            row.seoDescription || row.shortSummary || defaults.description,
          image:
            ogImageVariant(absUrl(editorImage, origin), origin) ??
            dynamicOgImageUrl("application", row.id, row.updatedAt, origin),
        };
      }

      case "models": {
        const [row] = await db
          .select({
            id: modelsTable.id,
            title: modelsTable.title,
            seoTitle: modelsTable.seoTitle,
            seoDescription: modelsTable.seoDescription,
            shortDescription: modelsTable.shortDescription,
            heroImage: modelsTable.heroImage,
            ogImage: modelsTable.ogImage,
            updatedAt: modelsTable.updatedAt,
          })
          .from(modelsTable)
          .where(and(eq(modelsTable.slug, slug), isNull(modelsTable.deletedAt)))
          .limit(1);
        if (!row) break;
        const editorImage =
          (row.ogImage && row.ogImage.trim()) ||
          (row.heroImage && row.heroImage.trim()) ||
          null;
        return {
          ...fallback,
          title: row.seoTitle || row.title || SITE_NAME,
          description:
            row.seoDescription || row.shortDescription || defaults.description,
          image:
            ogImageVariant(absUrl(editorImage, origin), origin) ??
            dynamicOgImageUrl("model", row.id, row.updatedAt, origin),
        };
      }

      case "workshops": {
        const [row] = await db
          .select({
            id: workshopsTable.id,
            title: workshopsTable.title,
            shortDescription: workshopsTable.shortDescription,
            heroImage: workshopsTable.heroImage,
            seo: workshopsTable.seo,
            updatedAt: workshopsTable.updatedAt,
          })
          .from(workshopsTable)
          .where(and(eq(workshopsTable.slug, slug), isNull(workshopsTable.deletedAt)))
          .limit(1);
        if (!row) break;
        const seoTitle = (row.seo?.title ?? "").trim();
        const seoDescription = (row.seo?.description ?? "").trim();
        const editorImage = (row.heroImage && row.heroImage.trim()) || null;
        return {
          ...fallback,
          title: seoTitle || row.title || SITE_NAME,
          description:
            seoDescription || row.shortDescription || defaults.description,
          image:
            ogImageVariant(absUrl(editorImage, origin), origin) ??
            dynamicOgImageUrl("workshop", row.id, row.updatedAt, origin),
        };
      }

      case "library":
      case "webinars": {
        const [row] = await db
          .select({
            id: collateralTable.id,
            title: collateralTable.title,
            seoTitle: collateralTable.seoTitle,
            subtitle: collateralTable.subtitle,
            description: collateralTable.description,
            heroImage: collateralTable.heroImage,
            updatedAt: collateralTable.updatedAt,
          })
          .from(collateralTable)
          .where(and(eq(collateralTable.slug, slug), isNull(collateralTable.deletedAt)))
          .limit(1);
        if (!row) break;
        const description =
          (row.subtitle && row.subtitle.trim()) ||
          (row.description && row.description.trim()) ||
          defaults.description;
        return {
          ...fallback,
          title: row.seoTitle || row.title || SITE_NAME,
          description,
          image:
            ogImageVariant(absUrl(row.heroImage, origin), origin) ??
            dynamicOgImageUrl("collateral", row.id, row.updatedAt, origin),
          ogType: "article",
        };
      }

      case "white-papers": {
        const [row] = await db
          .select({
            id: whitePapersTable.id,
            title: whitePapersTable.title,
            seoTitle: whitePapersTable.seoTitle,
            shortDescription: whitePapersTable.shortDescription,
            heroImage: whitePapersTable.heroImage,
            ogImage: whitePapersTable.ogImage,
            updatedAt: whitePapersTable.updatedAt,
          })
          .from(whitePapersTable)
          .where(and(eq(whitePapersTable.slug, slug), isNull(whitePapersTable.deletedAt)))
          .limit(1);
        if (!row) break;
        const editorImage =
          (row.ogImage && row.ogImage.trim()) || (row.heroImage && row.heroImage.trim()) || null;
        return {
          ...fallback,
          title: row.seoTitle || row.title || SITE_NAME,
          description: row.shortDescription || defaults.description,
          image:
            ogImageVariant(absUrl(editorImage, origin), origin) ??
            dynamicOgImageUrl("white-paper", row.id, row.updatedAt, origin),
        };
      }

      case "polaris": {
        const [row] = await db
          .select({
            id: polarisEpisodesTable.id,
            title: polarisEpisodesTable.title,
            seoTitle: polarisEpisodesTable.seoTitle,
            summary: polarisEpisodesTable.summary,
            seoDescription: polarisEpisodesTable.seoDescription,
            artworkUrl: polarisEpisodesTable.artworkUrl,
            ogImage: polarisEpisodesTable.ogImage,
            updatedAt: polarisEpisodesTable.updatedAt,
          })
          .from(polarisEpisodesTable)
          .where(
            and(
              eq(polarisEpisodesTable.slug, slug),
              isNull(polarisEpisodesTable.deletedAt),
            ),
          )
          .limit(1);
        if (!row) break;
        const editorImage =
          (row.ogImage && row.ogImage.trim()) ||
          (row.artworkUrl && row.artworkUrl.trim()) ||
          null;
        return {
          ...fallback,
          title: row.seoTitle || row.title,
          description:
            row.seoDescription || row.summary || defaults.description,
          image:
            ogImageVariant(absUrl(editorImage, origin), origin) ??
            dynamicOgImageUrl("polaris", row.id, row.updatedAt, origin),
          ogType: "article",
        };
      }

      case "events": {
        // Event detail pages live at /events/:slug. The share image is the
        // event's uploaded photo — new writes populate `imageMediaId`
        // (UUID → media), legacy rows still carry only the integer
        // `imageAssetId` (→ assets). Mirror the "prefer media, fall back to
        // asset" precedence in routes/events.ts:resolveEventImageUrl(). No
        // `deletedAt` on events; an archived event 410s at the API but its
        // OG data is harmless to resolve here. Falls back to the site
        // default OG image when no photo is attached.
        const [row] = await db
          .select({
            title: eventsTable.title,
            teaser: eventsTable.teaser,
            description: eventsTable.description,
            imageMediaId: eventsTable.imageMediaId,
            imageAssetId: eventsTable.imageAssetId,
          })
          .from(eventsTable)
          .where(eq(eventsTable.slug, slug))
          .limit(1);
        if (!row) break;
        const img =
          (await resolveMediaUrl(row.imageMediaId, origin)) ??
          (await resolveAssetUrl(row.imageAssetId, origin));
        return {
          ...fallback,
          title: `${row.title} | The Synozur Alliance`,
          description:
            (row.teaser && row.teaser.trim()) ||
            (row.description && row.description.trim()) ||
            defaults.description,
          image: img ?? defaults.image,
          ogType: "article",
        };
      }

      case "team": {
        const [row] = await db
          .select({
            name: teamMembersTable.name,
            jobTitle: teamMembersTable.jobTitle,
            shortDescription: teamMembersTable.shortDescription,
            imageUrl: teamMembersTable.imageUrl,
          })
          .from(teamMembersTable)
          .where(eq(teamMembersTable.slug, slug))
          .limit(1);
        if (!row) break;
        const description =
          (row.shortDescription && row.shortDescription.trim()) ||
          (row.jobTitle
            ? `${row.name} — ${row.jobTitle} at The Synozur Alliance.`
            : defaults.description);
        return {
          ...fallback,
          title: `${row.name} | The Synozur Alliance`,
          description,
          image: ogImageVariant(absUrl(row.imageUrl, origin), origin) ?? defaults.image,
          ogType: "article",
        };
      }

      case "start": {
        const [booking] = await db
          .select({
            title: bookingsTable.title,
            seoTitle: bookingsTable.seoTitle,
            seoDescription: bookingsTable.seoDescription,
            ogImageUrl: bookingsTable.ogImageUrl,
            teaser: bookingsTable.teaser,
            startsAt: bookingsTable.startsAt,
            endsAt: bookingsTable.endsAt,
          })
          .from(bookingsTable)
          .where(and(eq(bookingsTable.slug, slug), eq(bookingsTable.active, true)))
          .limit(1);
        if (!booking) break;
        const title = bookingOgTitle(booking, SITE_NAME);
        if (!title) break;
        return {
          ...fallback,
          title,
          description: booking.seoDescription || booking.teaser || defaults.description,
          image: ogImageVariant(absUrl(booking.ogImageUrl, origin), origin) ?? fallback.image,
        };
      }

      case "faq": {
        // /faq/:categorySlug — look up category for page-specific title/description.
        const [cat] = await db
          .select({
            name: faqCategoriesTable.name,
            description: faqCategoriesTable.description,
          })
          .from(faqCategoriesTable)
          .where(
            and(eq(faqCategoriesTable.slug, slug), isNull(faqCategoriesTable.deletedAt)),
          )
          .limit(1);
        if (!cat) break;
        return {
          ...fallback,
          title: `${cat.name} | FAQ | The Synozur Alliance`,
          description: cat.description || defaults.description,
        };
      }

      default:
        break;
    }
  } catch {
    // DB error — fall through to site defaults.
  }

  return fallback;
}

// ─── HTML renderer ────────────────────────────────────────────────────────────

export function renderOgHtml(og: OgData): string {
  const t = htmlEscape(og.title);
  const d = htmlEscape(og.description);
  const img = htmlEscape(og.image);
  const url = htmlEscape(og.url);
  const sn = htmlEscape(SITE_NAME);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>${t}</title>
<meta name="description" content="${d}" />
<meta property="og:type" content="${og.ogType}" />
<meta property="og:site_name" content="${sn}" />
<meta property="og:title" content="${t}" />
<meta property="og:description" content="${d}" />
<meta property="og:image" content="${img}" />
<meta property="og:url" content="${url}" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${t}" />
<meta name="twitter:description" content="${d}" />
<meta name="twitter:image" content="${img}" />
<link rel="canonical" href="${url}" />
</head>
<body>
<p><a href="${url}">${t}</a></p>
<p>${d}</p>
</body>
</html>`;
}
