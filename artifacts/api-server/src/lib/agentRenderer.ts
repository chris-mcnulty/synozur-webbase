import { answers, hero, sprintSchema, buyerRoute } from "../../../../lib/public-pages/index.mjs";
import { boardIsPublic, boardRoster } from "./board";
/**
 * Agent / crawler prerenderer.
 *
 * Search crawlers and AI agents that issue plain HTTP fetches (and do not
 * execute JavaScript) would otherwise receive the bare SPA shell from the
 * synozur artifact. This module produces a content-rich, server-rendered HTML
 * document for any public path: a real <h1>, body copy sourced from the same
 * DB content the SPA renders, a shared site nav, and pointers to sitemap.xml /
 * llms.txt so an agent landing on any page can crawl outward.
 *
 * Reuses resolveOgData() for per-route metadata (title / description /
 * canonical / OG image). Falls back gracefully: any unhandled route still gets
 * a non-empty document (og.title heading + description + nav), and any DB error
 * degrades to that same fallback rather than throwing.
 *
 * Consumed by:
 *   - GET /api/seo/page?path=  (routes/seo.ts) — the synozur edge (server.mjs)
 *     proxies AI / search / generic bots here.
 *   - socialBotRenderer middleware (secondary net for direct api-server hits).
 */

import { and, asc, desc, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";
import { publishedAtNullOrReachedSql } from "./publishWindow";
import type { SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import {
  db,
  siteSettingsTable,
  postsTable,
  servicesTable,
  solutionsTable,
  teamMembersTable,
  eventsTable,
  whitePapersTable,
  faqCategoriesTable,
  faqItemsTable,
  caseStudiesTable,
  workshopsTable,
  collateralTable,
  modelsTable,
  applicationsTable,
  aboutValuesTable,
  jobPostingsTable,
  postCategories,
  categoriesTable,
  polarisEpisodesTable,
  postTags,
  tagsTable,
  landingPagesTable,
  landingPageBlocks,
  isLandingPagePubliclyVisible,
} from "@workspace/db";
import { resolveOgData, htmlEscape, SITE_NAME, type OgData } from "./ogResolver";
import { siteOrigin } from "./siteOrigin";
import { ricosToHtml } from "./ricos";
import {
  buildLandingPageJsonLd,
  renderLandingPageBlocksHtml,
} from "./landingPageContent";

// Primary public sections every rendered page links to, so an agent can crawl
// outward from wherever it landed. Mirrors the SPA's primary nav.
const PRIMARY_NAV: ReadonlyArray<readonly [string, string]> = [
  ["/", "Home"],
  ["/insights", "Insights"],
  ["/team", "Team"],
  ["/events", "Events"],
  ["/about", "About"],
  ["/contact", "Contact"],
  ["/faq", "FAQ"],
];

/**
 * Strip executable / styling markup from first-party CMS HTML before relaying
 * it to third-party agents. Agents don't run JS, but we avoid passing through
 * <script>/<style> blocks, inline event handlers, and javascript: URLs as a
 * hygiene measure.
 */
export function sanitizeCmsHtml(html: string | null | undefined): string {
  if (!html) return "";
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/\son[a-z]+\s*=\s*"[^"]*"/gi, "")
    .replace(/\son[a-z]+\s*=\s*'[^']*'/gi, "")
    .replace(/javascript:/gi, "")
    .trim();
}

function fmtDate(d: Date | string | null | undefined): string {
  if (!d) return "";
  try {
    return new Date(d).toISOString().slice(0, 10);
  } catch {
    return "";
  }
}

/**
 * SQL fragment matching an artifact's publish window (publishedAt in the past or
 * null, unpublishedAt in the future or null). Mirrors the visibility filters in
 * routes/seo.ts so hub prerenders list exactly what the sitemap lists.
 */
function withinPublishWindow(
  publishedAt: PgColumn,
  unpublishedAt: PgColumn,
): SQL {
  return and(
    sql`(${publishedAt} is null or ${publishedAt} <= now())`,
    sql`(${unpublishedAt} is null or ${unpublishedAt} > now())`,
  ) as SQL;
}

// Variant for content types whose admin pickers are date-only (stored
// midnight UTC): rows dated "today" are already live (see lib/publishWindow).
function withinDateOnlyPublishWindow(
  publishedAt: PgColumn,
  unpublishedAt: PgColumn,
): SQL {
  return and(
    publishedAtNullOrReachedSql(publishedAt),
    sql`(${unpublishedAt} is null or ${unpublishedAt} > now())`,
  ) as SQL;
}

function navHtml(origin: string): string {
  const links = PRIMARY_NAV.map(
    ([href, label]) =>
      `<li><a href="${origin}${href}">${htmlEscape(label)}</a></li>`,
  ).join("");
  return `<nav aria-label="Primary"><ul>${links}</ul></nav>`;
}

function footerHtml(origin: string): string {
  return `<footer>
<p>Discover more from ${htmlEscape(SITE_NAME)}: <a href="${origin}/sitemap.xml">Sitemap</a> · <a href="${origin}/llms.txt">llms.txt</a></p>
</footer>`;
}

/**
 * Wrap resolved metadata + a body fragment into a complete HTML document.
 * Exported for unit testing the document shell without a DB.
 */
export function renderAgentDocument(
  og: OgData,
  mainHtml: string,
  jsonLd?: Record<string, unknown> | null,
): string {
  const t = htmlEscape(og.title);
  const d = htmlEscape(og.description);
  const img = htmlEscape(og.image);
  const url = htmlEscape(og.url);
  const sn = htmlEscape(SITE_NAME);
  const origin = siteOrigin();
  const jsonLdTag = jsonLd
    ? `\n<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, "\\u003c")}</script>`
    : "";
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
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
<link rel="icon" type="image/x-icon" href="${origin}/favicon.ico" />
<link rel="icon" type="image/png" href="${origin}/favicon.png" />${jsonLdTag}
</head>
<body>
<header>
<p><a href="${origin}/">${sn}</a></p>
${navHtml(origin)}
</header>
<main>
${mainHtml}
</main>
${footerHtml(origin)}
</body>
</html>`;
}

// ─── Per-route body builders ──────────────────────────────────────────────────
// Each returns an HTML fragment, or "" when there is no content to render (the
// orchestrator then falls back to the generic og title + description body).

async function isTribalLandingPageVisible(): Promise<boolean> {
  try {
    const [row] = await db
      .select()
      .from(landingPagesTable)
      .where(eq(landingPagesTable.slug, "tribal-first-nations"))
      .limit(1);
    return !!row && isLandingPagePubliclyVisible(row);
  } catch {
    return false;
  }
}

async function renderHome(origin: string, og: OgData): Promise<string> {
  const [settings] = await db
    .select({ copy: siteSettingsTable.homeContent })
    .from(siteSettingsTable)
    .where(eq(siteSettingsTable.id, 1))
    .limit(1)
    .catch(() => []);
  const intro = `<h1>${htmlEscape(settings?.copy?.heroHeadline ?? hero.headline)}</h1>
<p>${htmlEscape(settings?.copy?.heroSubheadline ?? hero.summary)}</p>
<h2><a href="/sprint#engagement">${htmlEscape(settings?.copy?.sprintHeadline ?? "The AI & North Star Sprint")}</a></h2>
<p>${htmlEscape(settings?.copy?.sprintBody ?? answers[1].text)}</p><p>${htmlEscape(answers[0].text)}</p>
<a href="/sprint#deliverables">What you’ll take away</a>`;
  const tribalVisible = await isTribalLandingPageVisible();
  const audienceItems = [
    "<li>Founder-led and PE-backed CEOs</li>",
    "<li>Boards and portfolio operators</li>",
    "<li>COOs, CTOs, and emerging Chief AI Officers</li>",
    ...(tribalVisible
      ? [
          `<li><a href="${origin}/tribal-first-nations">U.S. Tribal Nations &amp; Canadian First Nations — Explore the Champion System</a></li>`,
        ]
      : []),
  ].join("\n");
  const whoThisIsFor = `<section><h2>Who this is for</h2><p>Mid-market. Privately held. AI pressure is real — and time is limited.</p><ul>${audienceItems}</ul><p><a href="${origin}/fit">Is the Sprint right for you?</a> · <a href="${origin}/about">Why Synozur</a></p></section>`;
  try {
    const rows = await db
      .select({
        title: postsTable.title,
        slug: postsTable.slug,
        excerpt: postsTable.excerpt,
      })
      .from(postsTable)
      .where(and(eq(postsTable.status, "published"), isNull(postsTable.deletedAt), publishedAtNullOrReachedSql(postsTable.publishedAt)))
      .orderBy(desc(postsTable.publishedAt))
      .limit(10);
    if (!rows.length) return `${intro}\n${whoThisIsFor}`;
    const items = rows
      .map(
        (r) =>
          `<li><a href="${origin}/insights/${encodeURIComponent(r.slug)}">${htmlEscape(r.title)}</a>${r.excerpt ? ` — ${htmlEscape(r.excerpt)}` : ""}</li>`,
      )
      .join("\n");
    return `${intro}\n${whoThisIsFor}\n<section><h2>Latest insights</h2><ul>${items}</ul></section>`;
  } catch {
    return `${intro}\n${whoThisIsFor}`;
  }
}

async function renderFit(origin: string): Promise<string> {
  const tribalVisible = await isTribalLandingPageVisible();
  const tribalSection = tribalVisible
    ? `\n<section><p>Tribal Nations &amp; First Nations</p><h2>Working with U.S. Tribal Nations and Canadian First Nations</h2><p>Build trusted, sustainable AI capability through the Champion System—grounded in community priorities, designed in partnership, and governed by each Nation.</p><p><a href="${origin}/tribal-first-nations">Learn more about Tribal Nations &amp; First Nations</a></p></section>`
    : "";
  return `<section><p>Is this right for you?</p><h1>This work requires a certain level of readiness.</h1><p>The Sprint is most effective when leadership teams are ready to step back, align on what matters, and make decisions that will shape how the organization operates.</p></section>
<section><p>A strong fit</p><h2>The Sprint tends to create the most value when…</h2><ul><li>The leadership team recognizes that something is not working as it should — even if performance is still strong.</li><li>There is openness to rethinking how decisions are made and how priorities are set.</li><li>Strategic direction matters more than short-term activity.</li><li>AI is seen as an opportunity — but not yet fully understood at a leadership level.</li><li>Growth or change has introduced complexity that requires a more intentional operating model.</li></ul></section>
<section><h2>This work requires leadership engagement.</h2><p>It is not something that can be delegated.</p></section>
<section><p>A few honest caveats</p><h2>The Sprint may not be the right fit when…</h2><ul><li>The focus is on immediate implementation rather than clarity and direction.</li><li>Leadership alignment is not accessible at this stage.</li><li>The expectation is a predefined solution.</li></ul><p>If that's not the right time, that's okay. But when leadership is ready to define what matters — and align around it — that's where this work creates disproportionate impact.</p></section>${tribalSection}
<section><p>The next step</p><h2>If this resonates, the next step is straightforward.</h2><p>The Sprint begins with a focused conversation to understand your current state, leadership context, and where alignment may be breaking down. From there, we determine if the Sprint is the right intervention — and how it would create value in your specific situation.</p><ul><li>A 30–45 minute working discussion with your leadership context in mind.</li><li>A clear perspective on where alignment may be limiting progress.</li><li>An initial view of how the Sprint would be structured for your organization.</li></ul><p>This is not a generic discovery call. It is a focused, high-value conversation designed to determine whether this work is worth doing — and what it would look like if it is.</p><p><a href="${origin}/book">Schedule the conversation</a> · <a href="${origin}/case-studies">Or explore more case studies</a></p></section>`;
}

async function renderInsightsList(origin: string): Promise<string> {
  const rows = await db
    .select({
      title: postsTable.title,
      slug: postsTable.slug,
      excerpt: postsTable.excerpt,
      publishedAt: postsTable.publishedAt,
    })
    .from(postsTable)
    .where(and(eq(postsTable.status, "published"), isNull(postsTable.deletedAt)))
    .orderBy(desc(postsTable.publishedAt))
    .limit(50);
  if (!rows.length) return "";
  const items = rows
    .map((r) => {
      const date = fmtDate(r.publishedAt);
      const ex = r.excerpt ? `<p>${htmlEscape(r.excerpt)}</p>` : "";
      return `<li><h2><a href="${origin}/insights/${encodeURIComponent(r.slug)}">${htmlEscape(r.title)}</a></h2>${date ? `<p><time>${date}</time></p>` : ""}${ex}</li>`;
    })
    .join("\n");
  return `<h1>Insights</h1>\n<ul>${items}</ul>`;
}

export async function renderInsightDetail(slug: string, og: OgData, origin: string): Promise<string> {
  const [post] = await db
    .select({
      id: postsTable.id,
      excerpt: postsTable.excerpt,
      bodyHtml: postsTable.bodyHtml,
      publishedAt: postsTable.publishedAt,
    })
    .from(postsTable)
    .where(
      and(
        eq(postsTable.slug, slug),
        eq(postsTable.status, "published"),
        isNull(postsTable.deletedAt),
      ),
    )
    .limit(1);
  if (!post) return "";
  const date = fmtDate(post.publishedAt);
  const excerpt = post.excerpt ? `<p>${htmlEscape(post.excerpt)}</p>` : "";
  const body = sanitizeCmsHtml(post.bodyHtml);

  // Fetch related posts in the same category — creates crawl paths from
  // indexed posts into the long tail so Google discovers them.
  let relatedHtml = "";
  try {
    const [catRow] = await db
      .select({ categoryId: postCategories.categoryId })
      .from(postCategories)
      .where(eq(postCategories.postId, post.id))
      .limit(1);

    // Helper: fetch published posts by a set of IDs (excluding already-seen ones),
    // then re-order results to match the input `ids` order so caller-supplied
    // ranking (e.g. overlap-count) is preserved.
    const fetchPublishedByIds = async (
      ids: string[],
      excludeIds: Set<string>,
    ) => {
      const eligible = ids.filter((id) => !excludeIds.has(id));
      if (eligible.length === 0) return [];
      const rows = await db
        .select({
          id: postsTable.id,
          title: postsTable.title,
          slug: postsTable.slug,
          excerpt: postsTable.excerpt,
        })
        .from(postsTable)
        .where(
          and(
            inArray(postsTable.id, eligible),
            eq(postsTable.status, "published"),
            isNull(postsTable.deletedAt),
            publishedAtNullOrReachedSql(postsTable.publishedAt),
          ),
        );
      // Restore caller-supplied order (DB may return rows in any order).
      const byId = new Map(rows.map((r) => [r.id, r]));
      return eligible.map((id) => byId.get(id)).filter(Boolean) as typeof rows;
    };

    // --- Category-based related posts ---
    const seenIds = new Set<string>([post.id]);
    let related: { id: string; title: string; slug: string; excerpt: string | null }[] = [];

    if (catRow) {
      const siblingRows = await db
        .select({ postId: postCategories.postId })
        .from(postCategories)
        .where(eq(postCategories.categoryId, catRow.categoryId));
      // Sort siblings by postId for consistent ordering within a category.
      const siblingIds = siblingRows
        .map((r) => r.postId)
        .filter((id) => id !== post.id);

      if (siblingIds.length > 0) {
        related = await fetchPublishedByIds(siblingIds, seenIds);
        related = related.slice(0, 4);
        for (const r of related) seenIds.add(r.id);
      }
    }

    // --- Tag-based fallback: supplement when category yields fewer than 3 ---
    if (related.length < 3) {
      const tagRows = await db
        .select({ tagId: postTags.tagId })
        .from(postTags)
        .where(eq(postTags.postId, post.id));

      if (tagRows.length > 0) {
        const tagIds = tagRows.map((r) => r.tagId);

        // For every tag on this post, find sibling post IDs (excluding already-seen).
        const tagSiblingRows = await db
          .select({ postId: postTags.postId })
          .from(postTags)
          .where(
            and(
              inArray(postTags.tagId, tagIds),
              notInArray(postTags.postId, [...seenIds]),
            ),
          );

        // Count how many tags each sibling shares with the current post.
        const overlapCount = new Map<string, number>();
        for (const row of tagSiblingRows) {
          overlapCount.set(row.postId, (overlapCount.get(row.postId) ?? 0) + 1);
        }

        // Sort by overlap count (descending); take enough extras so the
        // publish-window filter has room to trim down to the target count.
        const needed = 3 - related.length;
        const candidates = [...overlapCount.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, needed * 3)
          .map(([id]) => id);

        if (candidates.length > 0) {
          // fetchPublishedByIds preserves the overlap-ranked candidate order.
          const tagRelated = await fetchPublishedByIds(candidates, seenIds);
          related = [...related, ...tagRelated.slice(0, needed)];
        }
      }
    }

    // Trim to at most 3 and render.
    const trimmed = related.slice(0, 3);
    if (trimmed.length > 0) {
      const items = trimmed
        .map(
          (r) =>
            `<li><a href="${origin}/insights/${encodeURIComponent(r.slug)}">${htmlEscape(r.title)}</a>${r.excerpt ? ` — ${htmlEscape(r.excerpt)}` : ""}</li>`,
        )
        .join("\n");
      relatedHtml = `<section aria-label="Related posts"><h2>Related posts</h2><ul>${items}</ul></section>`;
    }
  } catch {
    // Related posts are a crawl aid, not critical — degrade gracefully.
  }

  return `<h1>${htmlEscape(og.title)}</h1>${date ? `<p><time>${date}</time></p>` : ""}${excerpt}<article>${body}</article>${relatedHtml}`;
}

async function renderServiceDetail(slug: string, og: OgData): Promise<string> {
  const [row] = await db
    .select({
      heroTextHtml: servicesTable.heroTextHtml,
      blurbHtml: servicesTable.blurbHtml,
      secondaryTextHtml: servicesTable.secondaryTextHtml,
      tertiaryTextHtml: servicesTable.tertiaryTextHtml,
    })
    .from(servicesTable)
    .where(
      and(
        eq(servicesTable.slug, slug),
        eq(servicesTable.status, "published"),
        isNull(servicesTable.deletedAt),
      ),
    )
    .limit(1);
  if (!row) return "";
  const body = [
    row.blurbHtml,
    row.heroTextHtml,
    row.secondaryTextHtml,
    row.tertiaryTextHtml,
  ]
    .map(sanitizeCmsHtml)
    .filter(Boolean)
    .join("\n");
  if (!body) return "";
  return `<h1>${htmlEscape(og.title)}</h1><article>${body}</article>`;
}

async function renderSolutionDetail(slug: string, og: OgData): Promise<string> {
  const [row] = await db
    .select({
      heroTextHtml: solutionsTable.heroTextHtml,
      blurbHtml: solutionsTable.blurbHtml,
      secondaryTextHtml: solutionsTable.secondaryTextHtml,
      ourApproachTextHtml: solutionsTable.ourApproachTextHtml,
      acceleratorsHtml: solutionsTable.acceleratorsHtml,
    })
    .from(solutionsTable)
    .where(
      and(
        eq(solutionsTable.slug, slug),
        eq(solutionsTable.status, "published"),
        isNull(solutionsTable.deletedAt),
      ),
    )
    .limit(1);
  if (!row) return "";
  const body = [
    row.blurbHtml,
    row.heroTextHtml,
    row.secondaryTextHtml,
    row.ourApproachTextHtml,
    row.acceleratorsHtml,
  ]
    .map(sanitizeCmsHtml)
    .filter(Boolean)
    .join("\n");
  if (!body) return "";
  return `<h1>${htmlEscape(og.title)}</h1><article>${body}</article>`;
}

async function renderWhitePaperDetail(slug: string, og: OgData): Promise<string> {
  const [row] = await db
    .select({ bodyHtml: whitePapersTable.bodyHtml })
    .from(whitePapersTable)
    .where(
      and(
        eq(whitePapersTable.slug, slug),
        eq(whitePapersTable.status, "published"),
        isNull(whitePapersTable.deletedAt),
      ),
    )
    .limit(1);
  if (!row) return "";
  const body = sanitizeCmsHtml(row.bodyHtml);
  if (!body) return "";
  return `<h1>${htmlEscape(og.title)}</h1><article>${body}</article>`;
}

async function renderTeamList(origin: string): Promise<string> {
  const rows = await db
    .select({
      name: teamMembersTable.name,
      slug: teamMembersTable.slug,
      jobTitle: teamMembersTable.jobTitle,
      shortDescription: teamMembersTable.shortDescription,
    })
    .from(teamMembersTable)
    .where(eq(teamMembersTable.active, true))
    .orderBy(asc(teamMembersTable.manualSort), asc(teamMembersTable.name))
    .limit(200);
  if (!rows.length) return "";
  const items = rows
    .map((r) => {
      const job = r.jobTitle ? `<p>${htmlEscape(r.jobTitle)}</p>` : "";
      // shortDescription may contain CMS HTML (Wix markup) — sanitize rather
      // than escape so agents read real prose, not literal &lt;p&gt; tags.
      const bioHtml = sanitizeCmsHtml(r.shortDescription);
      const bio = bioHtml ? `<div>${bioHtml}</div>` : "";
      return `<li><h2><a href="${origin}/team/${encodeURIComponent(r.slug)}">${htmlEscape(r.name)}</a></h2>${job}${bio}</li>`;
    })
    .join("\n");
  return `<h1>Team</h1>\n<ul>${items}</ul>`;
}

async function renderTeamDetail(slug: string, og: OgData): Promise<string> {
  const [row] = await db
    .select({
      jobTitle: teamMembersTable.jobTitle,
      shortDescription: teamMembersTable.shortDescription,
      longDescription: teamMembersTable.longDescription,
    })
    .from(teamMembersTable)
    .where(and(eq(teamMembersTable.slug, slug), eq(teamMembersTable.active, true)))
    .limit(1);
  if (!row) return "";
  const job = row.jobTitle ? `<p>${htmlEscape(row.jobTitle)}</p>` : "";
  // longDescription is Wix Ricos JSON (matches the public /team-members/:slug
  // route, which also runs it through ricosToHtml); shortDescription is CMS HTML.
  const bio =
    sanitizeCmsHtml(ricosToHtml(row.longDescription)) ||
    sanitizeCmsHtml(row.shortDescription);
  return `<h1>${htmlEscape(og.title)}</h1>${job}<article>${bio}</article>`;
}

async function renderEventsList(origin: string): Promise<string> {
  const rows = await db
    .select({
      title: eventsTable.title,
      slug: eventsTable.slug,
      startDate: eventsTable.startDate,
      location: eventsTable.location,
      teaser: eventsTable.teaser,
    })
    .from(eventsTable)
    .orderBy(desc(eventsTable.startDate))
    .limit(100);
  if (!rows.length) return "";
  const items = rows
    .map((r) => {
      const date = fmtDate(r.startDate);
      const meta = [date, r.location ? htmlEscape(r.location) : ""]
        .filter(Boolean)
        .join(" · ");
      const teaser = r.teaser ? `<p>${htmlEscape(r.teaser)}</p>` : "";
      return `<li><h2><a href="${origin}/events/${encodeURIComponent(r.slug)}">${htmlEscape(r.title)}</a></h2>${meta ? `<p>${meta}</p>` : ""}${teaser}</li>`;
    })
    .join("\n");
  return `<h1>Events</h1>\n<ul>${items}</ul>`;
}

async function renderEventDetail(slug: string, og: OgData): Promise<string> {
  const [row] = await db
    .select({
      startDate: eventsTable.startDate,
      location: eventsTable.location,
      description: eventsTable.description,
      teaser: eventsTable.teaser,
    })
    .from(eventsTable)
    .where(eq(eventsTable.slug, slug))
    .limit(1);
  if (!row) return "";
  const date = fmtDate(row.startDate);
  const meta = [date, row.location ? htmlEscape(row.location) : ""]
    .filter(Boolean)
    .join(" · ");
  const body =
    sanitizeCmsHtml(row.description) ||
    (row.teaser ? `<p>${htmlEscape(row.teaser)}</p>` : "") ||
    (og.description ? `<p>${htmlEscape(og.description)}</p>` : "");
  return `<h1>${htmlEscape(og.title)}</h1>${meta ? `<p>${meta}</p>` : ""}${body ? `<article>${body}</article>` : ""}`;
}

async function renderFaqList(): Promise<string> {
  const [cats, items] = await Promise.all([
    db
      .select({
        id: faqCategoriesTable.id,
        name: faqCategoriesTable.name,
        description: faqCategoriesTable.description,
      })
      .from(faqCategoriesTable)
      .where(
        and(
          eq(faqCategoriesTable.status, "published"),
          isNull(faqCategoriesTable.deletedAt),
        ),
      )
      .orderBy(asc(faqCategoriesTable.displayOrder)),
    db
      .select({
        categoryId: faqItemsTable.categoryId,
        question: faqItemsTable.question,
        answerHtml: faqItemsTable.answerHtml,
      })
      .from(faqItemsTable)
      .where(
        and(
          eq(faqItemsTable.status, "published"),
          isNull(faqItemsTable.deletedAt),
        ),
      )
      .orderBy(asc(faqItemsTable.displayOrder)),
  ]);
  if (!cats.length) return "";
  const byCat = new Map<string, { question: string; answerHtml: string }[]>();
  for (const it of items) {
    const list = byCat.get(it.categoryId) ?? [];
    list.push({ question: it.question, answerHtml: it.answerHtml });
    byCat.set(it.categoryId, list);
  }
  const sections = cats
    .map((c) => {
      const qa = (byCat.get(c.id) ?? [])
        .map(
          (it) =>
            `<h3>${htmlEscape(it.question)}</h3><div>${sanitizeCmsHtml(it.answerHtml)}</div>`,
        )
        .join("\n");
      if (!qa) return "";
      const desc = c.description ? `<p>${htmlEscape(c.description)}</p>` : "";
      return `<section><h2>${htmlEscape(c.name)}</h2>${desc}${qa}</section>`;
    })
    .filter(Boolean)
    .join("\n");
  if (!sections) return "";
  return `<h1>Frequently Asked Questions</h1>\n${sections}`;
}

async function renderFaqCategory(categorySlug: string): Promise<string> {
  const [cat] = await db
    .select({
      id: faqCategoriesTable.id,
      name: faqCategoriesTable.name,
      description: faqCategoriesTable.description,
    })
    .from(faqCategoriesTable)
    .where(
      and(
        eq(faqCategoriesTable.slug, categorySlug),
        eq(faqCategoriesTable.status, "published"),
        isNull(faqCategoriesTable.deletedAt),
      ),
    )
    .limit(1);
  if (!cat) return "";
  const items = await db
    .select({
      question: faqItemsTable.question,
      answerHtml: faqItemsTable.answerHtml,
      slug: faqItemsTable.slug,
    })
    .from(faqItemsTable)
    .where(
      and(
        eq(faqItemsTable.categoryId, cat.id),
        eq(faqItemsTable.status, "published"),
        isNull(faqItemsTable.deletedAt),
      ),
    )
    .orderBy(asc(faqItemsTable.displayOrder));
  if (!items.length) return "";
  const qa = items
    .map(
      (it) =>
        `<h3><a href="/faq/${htmlEscape(categorySlug)}/${htmlEscape(it.slug)}">${htmlEscape(it.question)}</a></h3><div>${sanitizeCmsHtml(it.answerHtml)}</div>`,
    )
    .join("\n");
  const desc = cat.description ? `<p>${htmlEscape(cat.description)}</p>` : "";
  return `<h1>${htmlEscape(cat.name)}</h1>${desc}\n<p><a href="/faq">\u2190 All FAQ categories</a></p>\n${qa}`;
}

async function renderFaqItemDetail(
  categorySlug: string,
  itemSlug: string,
): Promise<string> {
  const [cat] = await db
    .select({ id: faqCategoriesTable.id, name: faqCategoriesTable.name })
    .from(faqCategoriesTable)
    .where(
      and(
        eq(faqCategoriesTable.slug, categorySlug),
        eq(faqCategoriesTable.status, "published"),
        isNull(faqCategoriesTable.deletedAt),
      ),
    )
    .limit(1);
  if (!cat) return "";
  const [item] = await db
    .select({
      question: faqItemsTable.question,
      answerHtml: faqItemsTable.answerHtml,
    })
    .from(faqItemsTable)
    .where(
      and(
        eq(faqItemsTable.categoryId, cat.id),
        eq(faqItemsTable.slug, itemSlug),
        eq(faqItemsTable.status, "published"),
        isNull(faqItemsTable.deletedAt),
      ),
    )
    .limit(1);
  if (!item) return "";
  return [
    `<h1>${htmlEscape(item.question)}</h1>`,
    `<p><a href="/faq">FAQ</a> \u203a <a href="/faq/${htmlEscape(categorySlug)}">${htmlEscape(cat.name)}</a></p>`,
    `<div>${sanitizeCmsHtml(item.answerHtml)}</div>`,
  ].join("\n");
}

async function renderSolutionsList(origin: string): Promise<string> {
  const rows = await db
    .select({
      title: solutionsTable.title,
      slug: solutionsTable.slug,
      blurbCopy: solutionsTable.blurbCopy,
      blurbHtml: solutionsTable.blurbHtml,
    })
    .from(solutionsTable)
    .where(
      and(
        isNull(solutionsTable.deletedAt),
        eq(solutionsTable.active, true),
        eq(solutionsTable.status, "published"),
        withinPublishWindow(
          solutionsTable.publishedAt,
          solutionsTable.unpublishedAt,
        ),
      ),
    )
    .orderBy(asc(solutionsTable.displayOrder))
    .limit(100);
  if (!rows.length) return "";
  const items = rows
    .map((r) => {
      const blurb =
        (r.blurbCopy ? `<p>${htmlEscape(r.blurbCopy)}</p>` : "") ||
        (r.blurbHtml ? `<div>${sanitizeCmsHtml(r.blurbHtml)}</div>` : "");
      return `<li><h2><a href="${origin}/solutions/${encodeURIComponent(r.slug)}">${htmlEscape(r.title)}</a></h2>${blurb}</li>`;
    })
    .join("\n");
  return `<h1>Solutions</h1>\n<ul>${items}</ul>`;
}

async function renderCaseStudiesList(origin: string): Promise<string> {
  const rows = await db
    .select({
      title: caseStudiesTable.title,
      slug: caseStudiesTable.slug,
      headline: caseStudiesTable.headline,
      summary: caseStudiesTable.summary,
      industry: caseStudiesTable.industry,
      client: caseStudiesTable.client,
      publishedAt: caseStudiesTable.publishedAt,
    })
    .from(caseStudiesTable)
    .where(
      and(
        isNull(caseStudiesTable.deletedAt),
        eq(caseStudiesTable.active, true),
        eq(caseStudiesTable.status, "published"),
        withinDateOnlyPublishWindow(
          caseStudiesTable.publishedAt,
          caseStudiesTable.unpublishedAt,
        ),
      ),
    )
    .orderBy(desc(caseStudiesTable.publishedAt))
    .limit(100);
  if (!rows.length) return "";
  const items = rows
    .map((r) => {
      const meta = [r.client, r.industry].filter(Boolean).map(htmlEscape).join(" · ");
      const blurb = r.headline || r.summary;
      const body = blurb ? `<p>${htmlEscape(blurb)}</p>` : "";
      return `<li><h2><a href="${origin}/case-studies/${encodeURIComponent(r.slug)}">${htmlEscape(r.title)}</a></h2>${meta ? `<p>${meta}</p>` : ""}${body}</li>`;
    })
    .join("\n");
  return `<h1>Case Studies</h1>\n<ul>${items}</ul>`;
}

async function renderWorkshopsList(origin: string): Promise<string> {
  const rows = await db
    .select({
      title: workshopsTable.title,
      slug: workshopsTable.slug,
      category: workshopsTable.category,
      shortDescription: workshopsTable.shortDescription,
    })
    .from(workshopsTable)
    .where(and(isNull(workshopsTable.deletedAt), eq(workshopsTable.active, true)))
    .orderBy(asc(workshopsTable.title))
    .limit(100);
  if (!rows.length) return "";
  const items = rows
    .map((r) => {
      const cat = r.category ? `<p>${htmlEscape(r.category)}</p>` : "";
      const desc = r.shortDescription
        ? `<p>${htmlEscape(r.shortDescription)}</p>`
        : "";
      return `<li><h2><a href="${origin}/workshops/${encodeURIComponent(r.slug)}">${htmlEscape(r.title)}</a></h2>${cat}${desc}</li>`;
    })
    .join("\n");
  return `<h1>Workshops</h1>\n<ul>${items}</ul>`;
}

async function renderModelsList(origin: string): Promise<string> {
  const rows = await db
    .select({
      title: modelsTable.title,
      slug: modelsTable.slug,
      shortDescription: modelsTable.shortDescription,
    })
    .from(modelsTable)
    .where(
      and(
        isNull(modelsTable.deletedAt),
        eq(modelsTable.active, true),
        eq(modelsTable.status, "published"),
        withinDateOnlyPublishWindow(modelsTable.publishedAt, modelsTable.unpublishedAt),
      ),
    )
    .orderBy(asc(modelsTable.title))
    .limit(100);
  if (!rows.length) return "";
  const items = rows
    .map((r) => {
      const desc = r.shortDescription
        ? `<p>${htmlEscape(r.shortDescription)}</p>`
        : "";
      return `<li><h2><a href="${origin}/models/${encodeURIComponent(r.slug)}">${htmlEscape(r.title)}</a></h2>${desc}</li>`;
    })
    .join("\n");
  return `<h1>Models</h1>\n<ul>${items}</ul>`;
}

async function renderApplicationsList(origin: string): Promise<string> {
  const rows = await db
    .select({
      title: applicationsTable.title,
      name: applicationsTable.name,
      slug: applicationsTable.slug,
      tagline: applicationsTable.tagline,
      shortSummary: applicationsTable.shortSummary,
    })
    .from(applicationsTable)
    .where(
      and(
        isNull(applicationsTable.deletedAt),
        eq(applicationsTable.active, true),
        eq(applicationsTable.status, "published"),
        withinDateOnlyPublishWindow(
          applicationsTable.publishedAt,
          applicationsTable.unpublishedAt,
        ),
      ),
    )
    .orderBy(asc(applicationsTable.title))
    .limit(100);
  if (!rows.length) return "";
  const items = rows
    .map((r) => {
      const label = r.name || r.title;
      const desc =
        (r.tagline ? `<p>${htmlEscape(r.tagline)}</p>` : "") ||
        (r.shortSummary ? `<p>${htmlEscape(r.shortSummary)}</p>` : "");
      return `<li><h2><a href="${origin}/applications/${encodeURIComponent(r.slug)}">${htmlEscape(label)}</a></h2>${desc}</li>`;
    })
    .join("\n");
  return `<h1>Applications</h1>\n<ul>${items}</ul>`;
}

// Collateral rows that don't have their own public landing routes under
// /library (mirrors routes/seo.ts sitemap logic).
const LIBRARY_EXCLUDED_TYPES = ["case_study", "event", "insight"] as const;

async function renderCollateralList(
  origin: string,
  opts: { heading: string; routeBase: string; where: SQL },
): Promise<string> {
  const rows = await db
    .select({
      title: collateralTable.title,
      slug: collateralTable.slug,
      subtitle: collateralTable.subtitle,
      description: collateralTable.description,
      type: collateralTable.type,
      publishedAt: collateralTable.publishedAt,
    })
    .from(collateralTable)
    .where(opts.where)
    .orderBy(desc(collateralTable.publishedAt))
    .limit(100);
  if (!rows.length) return "";
  const items = rows
    .map((r) => {
      const desc =
        (r.subtitle ? `<p>${htmlEscape(r.subtitle)}</p>` : "") ||
        (r.description ? `<p>${htmlEscape(r.description)}</p>` : "");
      return `<li><h2><a href="${origin}${opts.routeBase}/${encodeURIComponent(r.slug)}">${htmlEscape(r.title)}</a></h2>${desc}</li>`;
    })
    .join("\n");
  return `<h1>${htmlEscape(opts.heading)}</h1>\n<ul>${items}</ul>`;
}

function renderLibraryList(origin: string): Promise<string> {
  return renderCollateralList(origin, {
    heading: "Library",
    routeBase: "/library",
    where: and(
      isNull(collateralTable.deletedAt),
      eq(collateralTable.active, true),
      notInArray(collateralTable.type, [...LIBRARY_EXCLUDED_TYPES]),
    ) as SQL,
  });
}

function renderWebinarsList(origin: string): Promise<string> {
  return renderCollateralList(origin, {
    heading: "Webinars",
    routeBase: "/webinars",
    where: and(
      isNull(collateralTable.deletedAt),
      eq(collateralTable.active, true),
      eq(collateralTable.type, "webinar"),
    ) as SQL,
  });
}

// ─── Detail renderers ─────────────────────────────────────────────────────────

// Render one narrative section ({heading, body[], bullets?}) shared by the
// case-study challenge / approach / outcome blocks. Body entries are plain
// text paragraphs (escaped), not HTML.
function renderNarrativeSection(
  sec:
    | { heading?: string | null; body?: string[] | null; bullets?: string[] | null }
    | null
    | undefined,
): string {
  if (!sec) return "";
  const heading = sec.heading ? `<h2>${htmlEscape(sec.heading)}</h2>` : "";
  const paras = (sec.body ?? [])
    .filter(Boolean)
    .map((p) => `<p>${htmlEscape(p)}</p>`)
    .join("");
  const bulletItems = (sec.bullets ?? []).filter(Boolean);
  const bullets = bulletItems.length
    ? `<ul>${bulletItems.map((b) => `<li>${htmlEscape(b)}</li>`).join("")}</ul>`
    : "";
  if (!heading && !paras && !bullets) return "";
  return `${heading}${paras}${bullets}`;
}

function bulletSection(
  header: string | null | undefined,
  items: (string | null | undefined)[] | null | undefined,
): string {
  const list = (items ?? []).filter((i): i is string => Boolean(i));
  if (!list.length) return "";
  const h = header ? `<h2>${htmlEscape(header)}</h2>` : "";
  return `${h}<ul>${list.map((i) => `<li>${htmlEscape(i)}</li>`).join("")}</ul>`;
}

async function renderCaseStudyDetail(slug: string, og: OgData): Promise<string> {
  const [row] = await db
    .select({
      client: caseStudiesTable.client,
      industry: caseStudiesTable.industry,
      headline: caseStudiesTable.headline,
      summary: caseStudiesTable.summary,
      challenge: caseStudiesTable.challenge,
      approach: caseStudiesTable.approach,
      outcome: caseStudiesTable.outcome,
      metrics: caseStudiesTable.metrics,
      quoteText: caseStudiesTable.quoteText,
      quoteAttribution: caseStudiesTable.quoteAttribution,
    })
    .from(caseStudiesTable)
    .where(
      and(
        eq(caseStudiesTable.slug, slug),
        isNull(caseStudiesTable.deletedAt),
        eq(caseStudiesTable.active, true),
        eq(caseStudiesTable.status, "published"),
        withinDateOnlyPublishWindow(
          caseStudiesTable.publishedAt,
          caseStudiesTable.unpublishedAt,
        ),
      ),
    )
    .limit(1);
  if (!row) return "";
  const meta = [row.client, row.industry]
    .filter(Boolean)
    .map(htmlEscape)
    .join(" · ");
  const intro =
    (row.headline ? `<p>${htmlEscape(row.headline)}</p>` : "") +
    (row.summary ? `<p>${htmlEscape(row.summary)}</p>` : "");
  const challenge = renderNarrativeSection(row.challenge);
  const approach = (row.approach ?? [])
    .map(renderNarrativeSection)
    .filter(Boolean)
    .join("\n");
  const outcome = renderNarrativeSection(row.outcome);
  const metricItems = (row.metrics ?? []).filter((m) => m && (m.label || m.value));
  const metrics = metricItems.length
    ? `<ul>${metricItems
        .map(
          (m) =>
            `<li>${htmlEscape([m.value, m.label].filter(Boolean).join(" — "))}</li>`,
        )
        .join("")}</ul>`
    : "";
  const quote = row.quoteText
    ? `<blockquote><p>${htmlEscape(row.quoteText)}</p>${row.quoteAttribution ? `<cite>${htmlEscape(row.quoteAttribution)}</cite>` : ""}</blockquote>`
    : "";
  const body = [intro, challenge, approach, outcome, metrics, quote]
    .filter(Boolean)
    .join("\n");
  if (!body) return "";
  return `<h1>${htmlEscape(og.title)}</h1>${meta ? `<p>${meta}</p>` : ""}<article>${body}</article>`;
}

async function renderWorkshopDetail(slug: string, og: OgData): Promise<string> {
  const [row] = await db
    .select({
      shortDescription: workshopsTable.shortDescription,
      heroSubhead: workshopsTable.heroSubhead,
      pain: workshopsTable.pain,
      scope: workshopsTable.scope,
      process: workshopsTable.process,
      deliverables: workshopsTable.deliverables,
      outcomes: workshopsTable.outcomes,
      faq: workshopsTable.faq,
    })
    .from(workshopsTable)
    .where(
      and(
        eq(workshopsTable.slug, slug),
        isNull(workshopsTable.deletedAt),
        eq(workshopsTable.active, true),
      ),
    )
    .limit(1);
  if (!row) return "";
  const intro = [row.heroSubhead, row.shortDescription]
    .filter(Boolean)
    .map((p) => `<p>${htmlEscape(p)}</p>`)
    .join("");
  const pain = row.pain
    ? `${row.pain.header ? `<h2>${htmlEscape(row.pain.header)}</h2>` : ""}${row.pain.lead ? `<p>${htmlEscape(row.pain.lead)}</p>` : ""}${bulletSection(null, row.pain.tiles)}`
    : "";
  const scope = row.scope
    ? `${row.scope.header ? `<h2>${htmlEscape(row.scope.header)}</h2>` : ""}${row.scope.summary ? `<p>${htmlEscape(row.scope.summary)}</p>` : ""}${bulletSection(null, row.scope.bullets)}`
    : "";
  const process = bulletSection(row.process?.header, row.process?.steps);
  const deliverables = row.deliverables
    ? bulletSection(row.deliverables.header, [
        ...(row.deliverables.core ?? []),
        ...(row.deliverables.executive ?? []),
        ...(row.deliverables.enablement ?? []),
        ...(row.deliverables.addOns ?? []),
      ])
    : "";
  const outcomes = bulletSection(row.outcomes?.header, row.outcomes?.bullets);
  const faqItems = row.faq?.items ?? [];
  const faq = faqItems.length
    ? `${row.faq?.header ? `<h2>${htmlEscape(row.faq.header)}</h2>` : ""}${faqItems.map((it) => `<h3>${htmlEscape(it.q)}</h3><p>${htmlEscape(it.a)}</p>`).join("")}`
    : "";
  const body = [intro, pain, scope, process, deliverables, outcomes, faq]
    .filter(Boolean)
    .join("\n");
  if (!body) return "";
  return `<h1>${htmlEscape(og.title)}</h1><article>${body}</article>`;
}

async function renderModelDetail(slug: string, og: OgData): Promise<string> {
  const [row] = await db
    .select({
      shortDescription: modelsTable.shortDescription,
      longDescriptionHtml: modelsTable.longDescriptionHtml,
      dimensionsHtml: modelsTable.dimensionsHtml,
    })
    .from(modelsTable)
    .where(
      and(
        eq(modelsTable.slug, slug),
        isNull(modelsTable.deletedAt),
        eq(modelsTable.active, true),
        eq(modelsTable.status, "published"),
        withinDateOnlyPublishWindow(modelsTable.publishedAt, modelsTable.unpublishedAt),
      ),
    )
    .limit(1);
  if (!row) return "";
  const intro = row.shortDescription
    ? `<p>${htmlEscape(row.shortDescription)}</p>`
    : "";
  const body = [
    intro,
    sanitizeCmsHtml(row.longDescriptionHtml),
    sanitizeCmsHtml(row.dimensionsHtml),
  ]
    .filter(Boolean)
    .join("\n");
  if (!body) return "";
  return `<h1>${htmlEscape(og.title)}</h1><article>${body}</article>`;
}

async function renderApplicationDetail(
  slug: string,
  og: OgData,
): Promise<string> {
  const [row] = await db
    .select({
      tagline: applicationsTable.tagline,
      shortSummary: applicationsTable.shortSummary,
      descriptionParagraphs: applicationsTable.descriptionParagraphs,
    })
    .from(applicationsTable)
    .where(
      and(
        eq(applicationsTable.slug, slug),
        isNull(applicationsTable.deletedAt),
        eq(applicationsTable.active, true),
        eq(applicationsTable.status, "published"),
        withinDateOnlyPublishWindow(
          applicationsTable.publishedAt,
          applicationsTable.unpublishedAt,
        ),
      ),
    )
    .limit(1);
  if (!row) return "";
  const intro = [row.tagline, row.shortSummary]
    .filter(Boolean)
    .map((p) => `<p>${htmlEscape(p)}</p>`)
    .join("");
  const paras = (row.descriptionParagraphs ?? [])
    .filter(Boolean)
    .map((p) => `<p>${htmlEscape(p)}</p>`)
    .join("");
  const body = [intro, paras].filter(Boolean).join("\n");
  if (!body) return "";
  return `<h1>${htmlEscape(og.title)}</h1><article>${body}</article>`;
}

// Backs both /library/:slug and /webinars/:slug — a single collateral row keyed
// by slug. Visibility mirrors the collateral list renderers AND the sitemap: a
// webinar route requires type='webinar'; a library route excludes the same
// LIBRARY_EXCLUDED_TYPES the list/sitemap skip. Without the per-route type
// guard, bots could get a full body on a route the hub/sitemap intentionally
// omits.
async function renderCollateralDetail(
  slug: string,
  og: OgData,
  section: "library" | "webinars",
): Promise<string> {
  const typeFilter =
    section === "webinars"
      ? eq(collateralTable.type, "webinar")
      : notInArray(collateralTable.type, [...LIBRARY_EXCLUDED_TYPES]);
  const [row] = await db
    .select({
      subtitle: collateralTable.subtitle,
      description: collateralTable.description,
    })
    .from(collateralTable)
    .where(
      and(
        eq(collateralTable.slug, slug),
        isNull(collateralTable.deletedAt),
        eq(collateralTable.active, true),
        typeFilter,
      ),
    )
    .limit(1);
  if (!row) return "";
  const body =
    [
      row.subtitle ? `<p>${htmlEscape(row.subtitle)}</p>` : "",
      row.description ? `<p>${htmlEscape(row.description)}</p>` : "",
    ]
      .filter(Boolean)
      .join("\n") ||
    (og.description ? `<p>${htmlEscape(og.description)}</p>` : "");
  if (!body) return "";
  return `<h1>${htmlEscape(og.title)}</h1><article>${body}</article>`;
}

async function renderPolarisList(origin: string): Promise<string> {
  const rows = await db
    .select({
      title: polarisEpisodesTable.title,
      slug: polarisEpisodesTable.slug,
      episodeNumber: polarisEpisodesTable.episodeNumber,
      guestName: polarisEpisodesTable.guestName,
      summary: polarisEpisodesTable.summary,
      publishedAt: polarisEpisodesTable.publishedAt,
    })
    .from(polarisEpisodesTable)
    .where(
      and(
        isNull(polarisEpisodesTable.deletedAt),
        eq(polarisEpisodesTable.active, true),
        eq(polarisEpisodesTable.status, "published"),
        publishedAtNullOrReachedSql(polarisEpisodesTable.publishedAt),
        sql`(${polarisEpisodesTable.unpublishedAt} is null or ${polarisEpisodesTable.unpublishedAt} > now())`,
      ),
    )
    .orderBy(desc(polarisEpisodesTable.publishedAt), desc(polarisEpisodesTable.episodeNumber))
    .limit(100);
  if (!rows.length) return "";
  const items = rows
    .map((r) => {
      const epNum = r.episodeNumber ? `<p>Episode ${r.episodeNumber}</p>` : "";
      const guest = r.guestName ? `<p>Guest: ${htmlEscape(r.guestName)}</p>` : "";
      const summary = r.summary ? `<p>${htmlEscape(r.summary)}</p>` : "";
      return `<li><h2><a href="${origin}/polaris/${encodeURIComponent(r.slug)}">${htmlEscape(r.title)}</a></h2>${epNum}${guest}${summary}</li>`;
    })
    .join("\n");
  return `<h1>Polaris Podcast</h1>\n<p>Strategic conversations with transformation leaders.</p>\n<ul>${items}</ul>`;
}
async function renderAbout(): Promise<string> {
  const rows = await db
    .select({ title: aboutValuesTable.title, body: aboutValuesTable.body })
    .from(aboutValuesTable)
    .where(eq(aboutValuesTable.active, true))
    .orderBy(asc(aboutValuesTable.displayOrder));
  const valuesHtml = rows
    .map(
      (r) =>
        `<section><h2>${htmlEscape(r.title)}</h2>${r.body ? `<p>${htmlEscape(r.body)}</p>` : ""}</section>`,
    )
    .join("\n");
  return [
    "<h1>Our Story</h1>",
    "<p>Synozur, named for the North Star, guides organizations through the complexities of strategic transformation with decades of global advisory experience. We are an AI-native firm dedicated to helping founders, boards, and leadership teams navigate change \u2014 with measurable outcomes.</p>",
    "<p>Our approach is rooted in the North Star Method\u2122: Assess \u00b7 Define \u00b7 Deliver \u00b7 Outcomes. Transformation with momentum \u2014 AI-native, human-centered.</p>",
    valuesHtml,
  ]
    .filter(Boolean)
    .join("\n");
}

async function renderServicesOverviewHub(): Promise<string> {
  const rows = await db
    .select({
      title: servicesTable.title,
      slug: servicesTable.slug,
      blurbHtml: servicesTable.blurbHtml,
    })
    .from(servicesTable)
    .where(
      and(
        eq(servicesTable.status, "published"),
        isNull(servicesTable.deletedAt),
      ),
    )
    .orderBy(asc(servicesTable.title));
  if (!rows.length) return "";
  const items = rows
    .map((r) => {
      const desc = r.blurbHtml
        ? `<div>${sanitizeCmsHtml(r.blurbHtml)}</div>`
        : "";
      return `<section><h2><a href="/services/${htmlEscape(r.slug)}">${htmlEscape(r.title)}</a></h2>${desc}</section>`;
    })
    .join("\n");
  return `<h1>Solutions Overview</h1>\n<p>The Synozur Alliance offers a comprehensive suite of transformation services designed to help organizations navigate change, implement AI-first strategies, and deliver measurable outcomes.</p>\n${items}`;
}

async function renderCareersList(): Promise<string> {
  const rows = await db
    .select({
      title: jobPostingsTable.title,
      slug: jobPostingsTable.slug,
      department: jobPostingsTable.department,
      location: jobPostingsTable.location,
      employmentType: jobPostingsTable.employmentType,
      description: jobPostingsTable.description,
    })
    .from(jobPostingsTable)
    .where(eq(jobPostingsTable.status, "published"))
    .orderBy(desc(jobPostingsTable.publishedAt));
  const intro =
    "<h1>Careers at Synozur</h1>\n<p>Join the transformation team. We guide organizations through change rooted in people, powered by technology, and driven by purpose. We are always looking for exceptional thinkers, strategists, and builders who want to make the desirable achievable.</p>";
  if (!rows.length) {
    return `${intro}\n<p>No open positions at this time. Please check back soon or reach out to us directly at <a href="/contact">synozur.com/contact</a>.</p>`;
  }
  const items = rows
    .map((r) => {
      const meta = [
        r.department,
        r.location,
        r.employmentType ? r.employmentType.replace("_", " ") : "",
      ]
        .filter(Boolean)
        .join(" \u00b7 ");
      const desc = r.description
        ? `<p>${htmlEscape(r.description.slice(0, 240))}${r.description.length > 240 ? "\u2026" : ""}</p>`
        : "";
      return `<article><h2><a href="/careers/jobs/${htmlEscape(r.slug)}">${htmlEscape(r.title)}</a></h2>${meta ? `<p><em>${htmlEscape(meta)}</em></p>` : ""}${desc}</article>`;
    })
    .join("\n");
  return `${intro}\n${items}`;
}

async function renderCareerDetail(slug: string): Promise<string> {
  const [row] = await db
    .select({
      title: jobPostingsTable.title,
      department: jobPostingsTable.department,
      location: jobPostingsTable.location,
      employmentType: jobPostingsTable.employmentType,
      description: jobPostingsTable.description,
      descriptionParagraphs: jobPostingsTable.descriptionParagraphs,
      requirementsParagraphs: jobPostingsTable.requirementsParagraphs,
      salaryRange: jobPostingsTable.salaryRange,
    })
    .from(jobPostingsTable)
    .where(
      and(
        eq(jobPostingsTable.slug, slug),
        eq(jobPostingsTable.status, "published"),
      ),
    )
    .limit(1);
  if (!row) return "";
  const meta = [
    row.department,
    row.location,
    row.employmentType ? row.employmentType.replace("_", " ") : "",
  ]
    .filter(Boolean)
    .join(" \u00b7 ");
  const descParas = (row.descriptionParagraphs ?? [])
    .map((p) => `<p>${htmlEscape(p)}</p>`)
    .join("\n");
  const reqParas = (row.requirementsParagraphs ?? [])
    .map((p) => `<p>${htmlEscape(p)}</p>`)
    .join("\n");
  return [
    `<h1>${htmlEscape(row.title)}</h1>`,
    meta ? `<p><em>${htmlEscape(meta)}</em></p>` : "",
    row.salaryRange
      ? `<p><strong>Compensation:</strong> ${htmlEscape(row.salaryRange)}</p>`
      : "",
    descParas || (row.description ? `<p>${htmlEscape(row.description)}</p>` : ""),
    reqParas ? `<section><h2>Requirements</h2>${reqParas}</section>` : "",
    `<p><a href="/careers">\u2190 All open positions</a></p>`,
  ]
    .filter(Boolean)
    .join("\n");
}

function renderPrivacy(): string {
  return `<h1>Privacy Policy</h1>
<p>Synozur \u00b7 Effective Date: May 25, 2026 \u00b7 Last Modified: May 25, 2026</p>
<p>At Synozur, we are committed to protecting the privacy and security of our customers and partners. This privacy policy outlines our practices regarding the collection, use, and sharing of personal information.</p>
<h2>Collection of Information</h2>
<p>We collect personal information such as name, email address, phone number, and company affiliation when you register for our webinars, events, or newsletters; request information or assistance through our website; participate in surveys, promotions, or other marketing activities; or provide contact information at a Synozur-sponsored event.</p>
<p>We also collect the Internet protocol (IP) address used to connect your computer to the Internet, email address, computer and connection information, and session information including page response times and length of visits.</p>
<h2>Use of Information</h2>
<p>The information we collect is used to: provide you with the services or information you have requested; improve our products, services, and customer experience; communicate with you about updates, offers, and events; conduct market research and analysis; and comply with applicable laws and regulations.</p>
<h2>Cookie Handling</h2>
<p>Synozur uses cookies to enhance your browsing experience. Cookies are small text files stored on your device that help us understand how you interact with our website, remember your preferences, and improve our services.</p>
<h3>Types of Cookies We Use</h3>
<p><strong>Essential Cookies</strong> \u2014 necessary for the website to function properly, enabling you to navigate the site and access secure areas. <strong>Performance Cookies</strong> \u2014 collect information about how visitors use our website to help us improve performance and user experience. <strong>Functional Cookies</strong> \u2014 allow the website to remember choices you make and provide enhanced, more personalized features. <strong>Targeting Cookies</strong> \u2014 used to deliver advertisements relevant to your interests and measure the effectiveness of advertising campaigns.</p>
<h3>Managing Cookies</h3>
<p>You can manage your cookie preferences through your browser settings. Most browsers allow you to refuse cookies or alert you when cookies are being sent. However, disabling cookies may affect the functionality of our website and your ability to access certain features.</p>
<h3>Cookies and Technologies on synozur.com</h3>
<p>We use cookies and similar technologies on www.synozur.com to operate the site and measure and improve its performance. When you first visit the site, we present a cookie consent banner that lets you accept or decline non-essential cookies.</p>
<p><strong>Strictly necessary</strong> \u2014 always active; includes the consent-choice record and any session state needed to keep you signed in. <strong>Marketing and analytics (loaded only with your consent)</strong> \u2014 Google Analytics 4 (aggregate traffic and engagement), LinkedIn Insight Tag (campaign measurement), and Meta Pixel (ad effectiveness). None of these are loaded if you decline cookies.</p>
<h2>Sharing of Information</h2>
<p>We do not sell your personal information. We may share it with trusted service providers who assist us in operating our website and business, subject to confidentiality agreements. We may disclose information when required by law or to protect the rights and safety of our users.</p>
<h2>Data Retention and Security</h2>
<p>We retain personal information for as long as necessary to fulfil the purposes outlined in this statement or as required by law. We use industry-standard security measures including firewalls, encryption, and access controls to protect your data.</p>
<h2>Your Rights</h2>
<p>Depending on your jurisdiction, you may have rights to access, correct, delete, or restrict processing of your personal information. To exercise these rights or ask a privacy question, please contact us at <a href="/contact">synozur.com/contact</a>.</p>
<h2>Changes to This Statement</h2>
<p>We may update this privacy policy from time to time. We will notify you of any material changes by posting the updated policy on this page with a revised effective date.</p>`;
}

function renderTerms(): string {
  return `<h1>Terms of Service</h1>
<p>The Synozur Alliance LLC \u00b7 Effective Date: May 25, 2026 \u00b7 Last Modified: August 31, 2026</p>
<h2>1. Welcome to Synozur</h2>
<p>We're glad you're here. At Synozur, we believe in clarity and transparency. These Terms of Service (\u201cTerms\u201d) govern your access to and use of Synozur\u2019s website (www.synozur.com), free public tools (such as Orion), commercial software subscriptions (such as Vega and Orbit), and related services (collectively, the \u201cServices\u201d). By accessing or using our Services, you agree to be bound by these Terms.</p>
<p>Synozur, inspired by the ancient Greek term for the North Star, is dedicated to guiding organizations through transformation with empathy and precision. Our mission is to make the desirable achievable. These Terms reflect our commitment to building trust through genuine care and partnership.</p>
<h2>2. Acceptance of Terms</h2>
<p>By accessing, browsing, or using any of our Services\u2014whether free or paid\u2014you acknowledge that you have read, understood, and agree to be bound by these Terms, as well as our <a href="/privacy">Privacy Policy</a>. If you do not agree to these Terms, please do not use our Services. If you are using our Services on behalf of an organization, you represent and warrant that you have the authority to bind that organization to these Terms.</p>
<h2>3. Free Public Tools (Including Orion)</h2>
<p>Synozur offers certain tools and resources at no cost to the public, including Orion, our AI-powered transformation assessment tool. Free public tools are provided on an \u201cas is\u201d and \u201cas available\u201d basis. We cannot guarantee continuous, uninterrupted, or secure access; error-free operation; specific uptime or performance; or that use of a tool will meet your requirements. We may modify, suspend, disable, discontinue, or require commercial terms for any free tool at any time, with or without notice. Free tools are provided without warranties, and you use them entirely at your own risk.</p>
<h2>4. Commercial and Paid Software Subscriptions (Including Vega)</h2>
<p>Synozur offers commercial software subscriptions and paid services, including Orbit, our market analytics and GTM platform, Vega, our strategic operating system platform, advisory services, and other premium offerings. These services are governed by separate written agreements covering subscription terms, service levels, support, pricing, licenses, confidentiality, data protection, and any data processing addendum. If these Terms conflict with a separate written commercial agreement, the commercial agreement controls for the paid services covered by it.</p>
<p>Trial or pilot access is offered at Synozur's discretion and may be revoked, modified, limited, or terminated at any time. Trial features and terms may differ from paid subscriptions and do not guarantee conversion or ongoing availability. Changes to pricing, features, service levels, or other commercial terms will be communicated with reasonable advance notice where appropriate; new subscriptions are governed by the terms in effect when subscribed.</p>
<h2>5. User Accounts and Registration</h2>
<p>For Services requiring an account, you agree to provide accurate information, keep it current, protect your credentials, promptly report unauthorized access, accept responsibility for account activity, and not share access. We may suspend or terminate accounts that violate these Terms or remain inactive for extended periods. You may request cancellation by contacting <a href="mailto:contactus@synozur.com">contactus@synozur.com</a> or using available account-management features. Synozur is not liable for suspension, termination, or cancellation made under these Terms or a separate written agreement.</p>
<h2>6. Your Consent and Our Communications</h2>
<p>By using our Services, providing contact information, or registering for a tool or resource, you consent to communications about product updates, marketing, educational content, surveys, advisory services, newsletters, technical support, account matters, and important Service notices. Communications may be sent by email, phone, SMS/text message where provided, or other electronic means.</p>
<p>You may opt out of marketing communications by using an unsubscribe link, contacting us, or updating your preferences. Transactional and service-related communications may continue. We will honor opt-out requests within a reasonable timeframe, typically within 10 business days. Our <a href="/privacy">Privacy Policy</a> explains how information is collected, used, shared, protected, and retained.</p>
<p>We do not disclose personally identifiable data without consent except as described in our Privacy Policy. We may conduct anonymized research using aggregated data to identify generalized trends; such research will not expose individual identities or sensitive information.</p>
<h2>7. Intellectual Property Rights</h2>
<p>All content, software, tools, designs, graphics, text, code, trademarks, service marks, and other materials available through the Services are owned by or licensed to Synozur and protected by intellectual property laws. Subject to these Terms, Synozur grants a limited, non-exclusive, non-transferable, non-sublicensable, revocable license to use the Services for their intended purposes. You may not copy, modify, distribute, publicly display, scrape, reverse engineer, or remove proprietary notices without permission.</p>
<h2>8. Your Responsibilities and Prohibited Conduct</h2>
<p>You must use the Services lawfully, provide truthful information, comply with applicable laws, and respect Synozur's and others' rights. You may not interfere with or overload the Services, seek unauthorized access, transmit malware, harass others, commit fraud, scrape or data mine without permission, publish unlawful or infringing content, violate connected platforms' policies, impersonate others, probe or breach security, derive source code or underlying models and methods, use credential-stuffing or cracking tools, process personal information without required authority, or commercially exploit the Services without written authorization.</p>
<h2>9. Content You Publish Through the Services</h2>
<p>Some Services, including Orbit, allow you to author, schedule, and publish content to connected channels such as LinkedIn, X, Facebook, Instagram, and Bluesky. You retain ownership of content you create, upload, or publish. You grant Synozur a limited license to host, store, process, display, and transmit it only as needed to operate the Services.</p>
<p>You represent that you have the rights and permissions for Your Content, that it does not infringe others' rights, that it complies with applicable law and connected-platform terms, and that you are authorized to act for connected organizations and accounts. You may disconnect an account at any time; disconnection removes Synozur's stored credentials but does not unpublish content already posted.</p>
<h3>9.4 Sensitive Materials and Secure Submission</h3>
<p>Do not submit confidential, sensitive, regulated, privileged, financial, health, payment card, or highly restricted information unless the applicable Service is expressly designed and authorized for it and you use the secure submission method provided. Email is not a secure method for transmitting sensitive information. Contact Synozur for secure-transfer instructions when needed.</p>
<h3>9.5 Enforcement</h3>
<p>Synozur may review, remove, or refuse to publish content that we believe in good faith violates these Terms, applicable law, or a connected platform's policies. We may suspend access or integrations if use causes or may cause platform warnings, restrictions, suspension, or enforcement against Synozur.</p>
<h2>10. Third-Party Services and Links</h2>
<p>Our Services may link to or integrate with third-party services such as Microsoft 365, SharePoint, and social platforms. Those services remain subject to their own terms and privacy policies. Synozur acts within the permissions you grant and is not responsible for third-party content, policies, API changes, scope availability, or service interruptions.</p>
<h2>11. Limitation of Liability</h2>
<p>To the maximum extent permitted by law, Synozur and its affiliates, officers, directors, employees, agents, and licensors will not be liable for damages arising from free public tools. Total liability for claims related to free public tools will not exceed ten dollars ($10.00 USD). Liability for paid services is governed by the applicable commercial agreement; absent such terms, these limitations apply. Some jurisdictions do not allow these limitations.</p>
<h2>12. Disclaimer of Warranties</h2>
<p>Except as expressly provided in a separate commercial agreement, the Services are provided \u201cas is\u201d and \u201cas available\u201d without warranties. Synozur disclaims warranties of merchantability, fitness for a particular purpose, title, and non-infringement, and does not warrant uninterrupted, secure, or error-free operation, accurate results, correction of defects, or that the Services will meet your expectations. You use the Services at your own risk.</p>
<h2>13. Indemnification</h2>
<p>You agree to defend, indemnify, and hold harmless Synozur, its affiliates, and their representatives from claims, liabilities, damages, losses, costs, and reasonable attorneys' fees arising from your use or misuse of the Services, violation of these Terms or law, violation of another party's rights, Your Content, or breach of your representations and warranties.</p>
<h2>14. Termination</h2>
<p>We may suspend or terminate access to the Services in whole or in part at any time, with or without notice, if we believe you violated these Terms, created risk, or used the Services unlawfully, harmfully, inappropriately, or inconsistently with their intended operation. You may stop using the Services or request account termination. Commercial termination is governed by the applicable commercial agreement.</p>
<p>Upon termination, your right to use the Services ceases, we may delete your account and associated data, and surviving provisions remain in effect. We may investigate suspected violations, security incidents, or misuse and cooperate with law enforcement, regulators, affected platforms, service providers, and other appropriate parties.</p>
<h2>15. Changes to These Terms</h2>
<p>We may modify these Terms, update the Effective Date, post revised Terms at www.synozur.com, and notify users of material changes by email or website notice. Continued use after the effective date constitutes acceptance.</p>
<h2>16. Governing Law and Jurisdiction</h2>
<p>These Terms are governed by Washington law. Legal actions related to these Terms or the Services must be brought exclusively in state or federal courts located in Snohomish County, Washington, and you consent to that jurisdiction and venue.</p>
<h2>17. Dispute Resolution and Arbitration</h2>
<p>For disputes valued below $10,000, the parties will first attempt in good faith to resolve the matter through informal negotiation. If unresolved after 30 days, either party may pursue the matter in the courts described in Section 16. Either party may seek injunctive or other equitable relief to prevent irreparable harm.</p>
<h2>18. Additional Terms</h2>
<p>These Terms, the <a href="/privacy">Privacy Policy</a>, and any separate written commercial agreement are the entire agreement. No waiver is continuing, invalid provisions will be modified to the minimum extent necessary, you may not assign these Terms without consent, Synozur may assign them without restriction, and Synozur is not liable for delays caused by events outside its reasonable control.</p>
<h2>19. Contact Information</h2>
<p>The Synozur Alliance LLC, 13300 Bothell-Everett Highway, Suite 303, Mill Creek, WA 98012, United States. Email: <a href="mailto:contactus@synozur.com">contactus@synozur.com</a>. Website: <a href="https://www.synozur.com">https://www.synozur.com</a>. Privacy Policy: <a href="/privacy">https://www.synozur.com/privacy</a>.</p>`;
}

// ─── Orchestrator ─────────────────────────────────────────────────────────────

const STATIC_AGENT_HUBS = new Set([
  "board",
  "insights",
  "team",
  "events",
  "faq",
  "solutions",
  "case-studies",
  "workshops",
  "models",
  "applications",
  "library",
  "webinars",
  "polaris",
  "about",
  "fit",
  "careers",
  "services-overview",
  "privacy",
  "terms",
]);

async function renderMainContent(
  pathname: string,
  og: OgData,
  origin: string,
): Promise<string> {
  const clean = pathname.replace(/\/+$/, "") || "/";
  if (clean === "/") return renderHome(origin, og);
  if (/^\/board(?:\/|$)/i.test(clean)) {
    if (!await boardIsPublic()) return "<h1>Not found</h1>";
    const people = await boardRoster();
    const slug = clean.split("/")[2];
    if (slug) {
      const p = people.find(p => p.slug === decodeURIComponent(slug));
      if (!p) return "<h1>Not found</h1>";
      return `<h1>${htmlEscape(p.name)}</h1><p>${htmlEscape(p.jobTitle || "")}</p>${sanitizeCmsHtml(p.shortDescription)}${sanitizeCmsHtml(p.longDescription)}<p><a href="/board">Board of Advisors</a></p>`;
    }
    return `<h1>Board of Advisors</h1><ul>${people.map(p => `<li><h2><a href="${origin}/board/${encodeURIComponent(p.slug)}">${htmlEscape(p.name)}</a></h2><p>${htmlEscape(p.jobTitle || "")}</p>${sanitizeCmsHtml(p.shortDescription)}</li>`).join("")}</ul>`;
  }

  const parts = clean.replace(/^\//, "").split("/");
  const section = parts[0] ?? "";
  const slug = parts[1] ?? "";
  const leaf = parts[2] ?? "";

  // Three-segment paths: /faq/:category/:item and /careers/jobs/:slug
  if (leaf) {
    if (section === "faq") return renderFaqItemDetail(slug, leaf);
    if (section === "careers" && slug === "jobs") return renderCareerDetail(leaf);
    return "";
  }

  if (!slug) {
    switch (section) {
      case "insights":
        return renderInsightsList(origin);
      case "team":
        return renderTeamList(origin);
      case "events":
        return renderEventsList(origin);
      case "faq":
        return renderFaqList();
      case "solutions":
        return renderSolutionsList(origin);
      case "case-studies":
        return renderCaseStudiesList(origin);
      case "workshops":
        return renderWorkshopsList(origin);
      case "models":
        return renderModelsList(origin);
      case "applications":
        return renderApplicationsList(origin);
      case "library":
        return renderLibraryList(origin);
      case "webinars":
        return renderWebinarsList(origin);
      case "polaris":
        return renderPolarisList(origin);
      case "about":
        return renderAbout();
      case "fit":
        return renderFit(origin);
      case "careers":
        return renderCareersList();
      case "services-overview":
        return renderServicesOverviewHub();
      case "privacy":
        return renderPrivacy();
      case "terms":
        return renderTerms();
      default:
        return "";
    }
  }

  switch (section) {
    case "insights":
      return renderInsightDetail(slug, og, origin);
    case "services":
      return renderServiceDetail(slug, og);
    case "services-overview":
      // /services-overview/default is the hub view; named slugs are service detail pages.
      if (slug === "default") return renderServicesOverviewHub();
      return renderServiceDetail(slug, og);
    case "faq":
      return renderFaqCategory(slug);
    case "solutions":
      return renderSolutionDetail(slug, og);
    case "team":
      return renderTeamDetail(slug, og);
    case "events":
      return renderEventDetail(slug, og);
    case "white-papers":
      return renderWhitePaperDetail(slug, og);
    case "case-studies":
      return renderCaseStudyDetail(slug, og);
    case "workshops":
      return renderWorkshopDetail(slug, og);
    case "models":
      return renderModelDetail(slug, og);
    case "applications":
      return renderApplicationDetail(slug, og);
    case "library":
      return renderCollateralDetail(slug, og, "library");
    case "webinars":
      return renderCollateralDetail(slug, og, "webinars");
    case "polaris":
      return renderPolarisDetail(slug, og);
    default:
      return "";
  }
}

async function renderLandingPage(
  slug: string,
  og: OgData,
  origin: string,
): Promise<{ html: string; jsonLd: Record<string, unknown> } | null> {
  if (!/^[a-z0-9-]+$/i.test(slug)) return null;
  const [row] = await db
    .select()
    .from(landingPagesTable)
    .where(eq(landingPagesTable.slug, slug.toLowerCase()))
    .limit(1);
  if (!row || !isLandingPagePubliclyVisible(row)) return null;
  const blocks = landingPageBlocks(row);
  const canonicalUrl = row.seoCanonicalUrl?.trim()
    ? (row.seoCanonicalUrl.trim().startsWith("/")
      ? `${origin}${row.seoCanonicalUrl.trim()}`
      : row.seoCanonicalUrl.trim())
    : og.url;
  return {
    html: renderLandingPageBlocksHtml(blocks, origin, og.title),
    jsonLd: buildLandingPageJsonLd(
      { title: row.title, seoDescription: row.seoDescription ?? og.description, blocks },
      canonicalUrl,
      origin,
      SITE_NAME,
    ),
  };
}

/**
 * Build a complete, content-rich HTML document for the given public pathname.
 * Always resolves to a non-empty document — unhandled routes and DB errors
 * degrade to the resolved title + description + site nav.
 */
export async function buildAgentPageHtml(pathname: string): Promise<string> {
  const og = await resolveOgData(buyerRoute(pathname) ? pathname.replace(/\/+$/, "") || "/" : pathname);
  const origin = siteOrigin();
  let main = "";
  let jsonLd: Record<string, unknown> | null = null;
  try {
    const clean = pathname.replace(/\/+$/, "") || "/";
    const parts = clean.replace(/^\//, "").split("/");
    if (buyerRoute(clean)) {
      switch (clean) {
        case "/sprint":
          jsonLd = sprintSchema;
          main = `<h1>The problem isn't how fast you're moving. It's that your leadership team isn't aligned on what matters most.</h1>
          <h2>AI &amp; North Star Sprint questions</h2>` + answers.map(({id,question,text}) =>
            `<h3 id="${id}">${htmlEscape(question)}</h3><p>${htmlEscape(text)
              .replace('Book a conversation','<a href="/book">Book a conversation</a>')
              .replace('contact us','<a href="/contact">contact us</a>')}</p>`).join('');
          break;
        case "/proof":
          main = `<h1>Outcomes we can prove.</h1><p>Explore where teams started, where they landed and the measurable difference in between.</p>
          <ul><li><a href="/case-studies/transforming-management-frameworks-at-microsoft">Transforming management frameworks at Microsoft</a></li>
          <li><a href="/case-studies/ai-transformation-at-a-private-equity-portfolio-company">AI transformation at a private equity portfolio company</a></li></ul>
          <a href="/case-studies">Explore more case studies</a>`;
          break;
        case "/book":
          main = `<h1>Schedule the conversation.</h1><p>This is a focused working conversation — designed to understand your current context, where alignment may be breaking down, and whether the Sprint is the right next step.</p>
          <h2>What to expect</h2><p>A 30–45 minute discussion grounded in your leadership context. Bring your role, the primary challenge you’re navigating and whether AI or operating model changes are part of the discussion.</p>
          <h2>Choose a time</h2><p>Use the interactive Microsoft Bookings calendar with JavaScript enabled. You must select and confirm your own appointment. If the calendar is unavailable, <a href="/contact">contact us</a>.</p>`;
          break;
        case "/contact":
          main = `<h1>Start the conversation.</h1><p>Tell us about the work you are doing. We read every message and reply personally — usually within two business days.</p>
          <h2>Write to Synozur</h2><p>Use the interactive form with your name, company, email, inquiry type and message for consulting, partnerships, software support or general questions. Or email <a href="mailto:contactus@synozur.com">contactus@synozur.com</a>.</p>`;
          break;
        case "/fit":
          main = await renderFit(origin) + '<p><a href="/sprint#audience">Who we help</a> · <a href="/sprint#adoption">How change lasts</a></p>';
          break;
        default:
          main = await renderHome(origin, og);
      }
      main += `<p><a href="/sprint">AI &amp; North Star Sprint</a> · <a href="/fit">Is it a fit?</a> · <a href="/book">Book a conversation</a> · <a href="/contact">Contact us</a></p>
      <p><a rel="service-desc" href="/api/enquiries/openapi.json">Enquiry draft API</a> — permission required; a person must review and send within 30 minutes. No automated bookings.</p>`;
    } else if (parts.length === 1 && parts[0] && !STATIC_AGENT_HUBS.has(parts[0])) {
      const lp = await renderLandingPage(parts[0], og, origin);
      if (lp) {
        main = lp.html;
        jsonLd = lp.jsonLd;
      }
    } else {
      main = await renderMainContent(pathname, og, origin);
    }
  } catch {
    main = "";
  }
  if (!main) {
    main = `<h1>${htmlEscape(og.title)}</h1>\n<p>${htmlEscape(og.description)}</p>`;
  }
  const html = renderAgentDocument(og, main, jsonLd);
  return await boardIsPublic().catch(() => false)
    ? html.replace("</nav>", `<a href="${origin}/board">Board</a></nav>`)
    : html;
}

async function renderPolarisDetail(slug: string, og: OgData): Promise<string> {
  const [row] = await db
    .select({
      episodeNumber: polarisEpisodesTable.episodeNumber,
      guestName: polarisEpisodesTable.guestName,
      summary: polarisEpisodesTable.summary,
      transcriptHtml: polarisEpisodesTable.transcriptHtml,
      publishedAt: polarisEpisodesTable.publishedAt,
    })
    .from(polarisEpisodesTable)
    .where(
      and(
        eq(polarisEpisodesTable.slug, slug),
        isNull(polarisEpisodesTable.deletedAt),
        eq(polarisEpisodesTable.active, true),
        eq(polarisEpisodesTable.status, "published"),
        publishedAtNullOrReachedSql(polarisEpisodesTable.publishedAt),
        sql`(${polarisEpisodesTable.unpublishedAt} is null or ${polarisEpisodesTable.unpublishedAt} > now())`,
      ),
    )
    .limit(1);
  if (!row) return "";
  const date = fmtDate(row.publishedAt);
  const meta = [
    row.episodeNumber ? `Episode ${row.episodeNumber}` : "",
    row.guestName ? `Guest: ${htmlEscape(row.guestName)}` : "",
    date,
  ]
    .filter(Boolean)
    .join(" · ");
  const summary = row.summary ? `<p>${htmlEscape(row.summary)}</p>` : "";
  const transcript = row.transcriptHtml
    ? `<section><h2>Transcript</h2>${sanitizeCmsHtml(row.transcriptHtml)}</section>`
    : "";
  return `<h1>${htmlEscape(og.title)}</h1>${meta ? `<p>${meta}</p>` : ""}${summary}${transcript}`;
}
