/**
 * Server-side text and HTML extraction for landing-page blocks.
 *
 * One place that knows which fields of every block type carry readable copy,
 * so the editorial (Ask Synozur) index and the crawler prerender stay in step
 * with the public renderer. When a block type is added to the landing-page
 * union, add it here too — the exhaustive `switch` makes TypeScript flag a
 * missing case.
 */
import type { LandingPageBlock } from "@workspace/db";

function stripHtml(html: string): string {
  return html
    .replace(/<\s*(br|\/p|\/li|\/h[1-6])\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
}

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function sanitize(html: string): string {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/\son[a-z]+\s*=\s*"[^"]*"/gi, "")
    .replace(/\son[a-z]+\s*=\s*'[^']*'/gi, "")
    .replace(/javascript:/gi, "")
    .trim();
}

const opt = (...values: (string | null | undefined)[]): string[] =>
  values.filter((v): v is string => typeof v === "string" && v.trim() !== "");

/** Plain-text fragments for one block, in reading order. */
export function landingPageBlockText(block: LandingPageBlock): string[] {
  if (block.hidden) return [];
  switch (block.type) {
    case "hero":
      return opt(block.eyebrow, block.title, block.subtitle);
    case "richText":
      return opt(block.heading, stripHtml(block.bodyHtml));
    case "cardGrid":
      return [
        ...opt(block.heading, block.intro),
        ...block.cards.flatMap((c) => opt(c.code, c.title, c.description)),
      ];
    case "cta":
      return opt(block.heading, block.body);
    case "image":
      return opt(block.caption);
    case "faq":
      return [...opt(block.heading), ...block.items.flatMap((i) => opt(i.q, i.a))];
    case "splitHero":
      return opt(block.eyebrow, block.title, block.subtitle);
    case "mediaText":
      return opt(block.eyebrow, block.heading, stripHtml(block.bodyHtml));
    case "governanceDiagram":
      return [
        ...opt(block.eyebrow, block.heading, block.intro),
        `${block.inputs.join(" and ")} inform: ${block.steps.map((s) => s.title).join(" → ")}.`,
        ...block.steps.flatMap((s) => opt(s.description)),
        block.feedbackLabel,
        `${block.guardrailsLabel?.trim() || "Applies throughout"}: ${block.guardrails.join(", ")}.`,
        block.caption,
      ];
    case "rolesEcosystem":
      return [
        ...opt(block.eyebrow, block.heading, block.intro, block.centerLabel, block.centerDescription),
        ...block.roles.flatMap((r) => opt(r.title, r.description)),
        block.caption,
      ];
    case "methodJourney":
      return [
        ...opt(block.eyebrow, block.heading, block.intro),
        ...block.steps.flatMap((s) => opt(s.title, s.description)),
        ...opt(block.throughline),
      ];
    case "imageDivider":
      return opt(block.caption);
    case "collection":
      // Only section copy: linked items are indexed under their own sources
      // and may not be published yet.
      return opt(block.heading, block.intro, block.viewAll?.enabled
        ? block.viewAll.label?.trim() || (block.variant === "insights" ? "View all Insights" : "View all")
        : null);
    default: {
      const unknownBlock: never = block;
      void unknownBlock;
      return [];
    }
  }
}

/** All readable copy for a page, joined into paragraphs. */
export function landingPageText(blocks: LandingPageBlock[]): string {
  return blocks
    .flatMap(landingPageBlockText)
    .map((s) => s.trim())
    .filter(Boolean)
    .join("\n\n");
}

function link(href: string, label: string, origin: string): string {
  const abs = href.startsWith("/") ? `${origin}${href}` : href;
  return `<a href="${esc(abs)}">${esc(label)}</a>`;
}

function buttons(list: { label: string; href: string }[] | null | undefined, origin: string): string {
  const items = (list ?? []).filter((b) => b.label.trim() && b.href.trim() && !b.href.startsWith("#"));
  return items.length ? `<p>${items.map((b) => link(b.href, b.label, origin)).join(" · ")}</p>` : "";
}

const h2 = (s: string | null | undefined) => (s && s.trim() ? `<h2>${esc(s)}</h2>` : "");
const p = (s: string | null | undefined) => (s && s.trim() ? `<p>${esc(s)}</p>` : "");

/**
 * Semantic HTML for crawlers / AI agents. The page title is the first
 * hero-style block's title (rendered as the only <h1>); later sections use
 * <h2>/<h3>. Diagrams are expressed as ordered lists with their captions.
 */
export function renderLandingPageBlocksHtml(
  blocks: LandingPageBlock[],
  origin: string,
  fallbackTitle: string,
): string {
  let h1Used = false;
  const out: string[] = [];
  for (const block of blocks) {
    if (block.hidden) continue;
    switch (block.type) {
      case "hero":
      case "splitHero": {
        const tag = h1Used ? "h2" : "h1";
        h1Used = true;
        out.push(
          `<section>${p(block.eyebrow)}<${tag}>${esc(block.title)}</${tag}>${p(block.subtitle)}${
            block.type === "splitHero" ? buttons(block.buttons, origin) : ""
          }</section>`,
        );
        break;
      }
      case "richText":
        out.push(`<section>${h2(block.heading)}${sanitize(block.bodyHtml)}</section>`);
        break;
      case "mediaText":
        out.push(
          `<section>${p(block.eyebrow)}${h2(block.heading)}${sanitize(block.bodyHtml)}${buttons(block.buttons, origin)}</section>`,
        );
        break;
      case "cardGrid":
        out.push(
          `<section>${h2(block.heading)}${p(block.intro)}<ul>${block.cards
            .map((c) => {
              const title = c.url ? link(c.url, c.title, origin) : esc(c.title);
              return `<li><h3>${c.code ? `${esc(c.code)}: ` : ""}${title}</h3>${p(c.description)}</li>`;
            })
            .join("")}</ul></section>`,
        );
        break;
      case "cta":
        out.push(`<section>${h2(block.heading)}${p(block.body)}${buttons(block.buttons, origin)}</section>`);
        break;
      case "image":
        if (block.caption) out.push(`<figure><figcaption>${esc(block.caption)}</figcaption></figure>`);
        break;
      case "imageDivider":
        if (block.caption) out.push(`<figure><figcaption>${esc(block.caption)}</figcaption></figure>`);
        break;
      case "faq":
        out.push(
          `<section>${h2(block.heading)}<dl>${block.items
            .map((i) => `<dt>${esc(i.q)}</dt><dd>${esc(i.a)}</dd>`)
            .join("")}</dl></section>`,
        );
        break;
      case "governanceDiagram":
        out.push(
          `<section>${p(block.eyebrow)}${h2(block.heading)}${p(block.intro)}<figure>` +
            `<p>${esc(block.inputs.join(" and "))} inform:</p><ol>${block.steps
              .map((s) => `<li><strong>${esc(s.title)}</strong>${s.description ? ` — ${esc(s.description)}` : ""}</li>`)
              .join("")}</ol>${p(block.feedbackLabel)}<p>${esc(block.guardrailsLabel?.trim() || "Applies throughout")}: ${esc(
              block.guardrails.join(" · "),
            )}</p><figcaption>${esc(block.caption)}</figcaption></figure></section>`,
        );
        break;
      case "rolesEcosystem":
        out.push(
          `<section>${p(block.eyebrow)}${h2(block.heading)}${p(block.intro)}<figure><p><strong>${esc(
            block.centerLabel,
          )}</strong>${block.centerDescription ? ` — ${esc(block.centerDescription)}` : ""}</p><ul>${block.roles
            .map((r) => `<li><strong>${esc(r.title)}</strong>${r.description ? ` — ${esc(r.description)}` : ""}</li>`)
            .join("")}</ul><figcaption>${esc(block.caption)}</figcaption></figure></section>`,
        );
        break;
      case "collection": {
        // Section copy only; linked items may be unpublished and are rendered
        // on their own pages.
        const viewAll = block.viewAll?.enabled ? buttons([{
          label: block.viewAll.label?.trim() || (block.variant === "insights" ? "View all Insights" : "View all"),
          href: block.viewAll.url?.trim() || (block.variant === "insights" ? "/insights" : "/library"),
        }], origin) : "";
        if (block.heading || block.intro || viewAll) out.push(`<section>${h2(block.heading)}${p(block.intro)}${viewAll}</section>`);
        break;
      }
      case "methodJourney":
        out.push(
          `<section>${p(block.eyebrow)}${h2(block.heading)}${p(block.intro)}<ol>${block.steps
            .map((s) => `<li><h3>${esc(s.title)}</h3>${p(s.description)}</li>`)
            .join("")}</ol>${p(block.throughline)}</section>`,
        );
        break;
      default: {
        const unknownBlock: never = block;
        void unknownBlock;
      }
    }
  }
  if (!h1Used) out.unshift(`<h1>${esc(fallbackTitle)}</h1>`);
  return out.join("\n");
}

function absoluteUrl(href: string, origin: string): string {
  if (/^[a-z]+:/i.test(href) || href.startsWith("//")) return href;
  if (href.startsWith("/")) return `${origin}${href}`;
  return href;
}

/**
 * Structured data (WebPage + optional ItemList / FAQPage) for crawler HTML,
 * mirroring the client LandingPageView JSON-LD and excluding hidden blocks.
 */
export function buildLandingPageJsonLd(
  page: {
    title: string;
    seoDescription?: string | null;
    blocks: LandingPageBlock[];
  },
  canonicalUrl: string,
  origin: string,
  siteName: string,
): Record<string, unknown> {
  const visibleBlocks = page.blocks.filter((block) => !block.hidden);
  const cardGrid = visibleBlocks.find(
    (b): b is Extract<LandingPageBlock, { type: "cardGrid" }> => b.type === "cardGrid",
  );
  const faq = visibleBlocks.find(
    (b): b is Extract<LandingPageBlock, { type: "faq" }> => b.type === "faq" && b.items.length > 0,
  );

  const webPage: Record<string, unknown> = {
    "@type": "WebPage",
    name: page.title,
    url: canonicalUrl,
    ...(page.seoDescription ? { description: page.seoDescription } : {}),
    isPartOf: { "@type": "WebSite", name: siteName, url: origin },
  };

  if (cardGrid && cardGrid.cards.length > 0) {
    webPage.mainEntity = {
      "@type": "ItemList",
      numberOfItems: cardGrid.cards.length,
      itemListElement: cardGrid.cards.map((c, i) => ({
        "@type": "ListItem",
        position: i + 1,
        url: c.url ? absoluteUrl(c.url, origin) : canonicalUrl,
        name: c.title,
      })),
    };
  }

  if (!faq) {
    return { "@context": "https://schema.org", ...webPage };
  }

  const faqPage = {
    "@type": "FAQPage",
    mainEntity: faq.items.map((it) => ({
      "@type": "Question",
      name: it.q,
      acceptedAnswer: { "@type": "Answer", text: it.a },
    })),
  };

  return {
    "@context": "https://schema.org",
    "@graph": [webPage, faqPage],
  };
}
