/**
 * Wire-format Zod schemas for landing-page block payloads.
 *
 * Lives outside `routes/landingPages.ts` so a pure-validation unit test
 * can import the contract without booting Express or requiring a
 * DATABASE_URL. The route file re-exports `BlockSchema` for backward
 * compatibility with anything that imports from it.
 *
 * Adding a new block type:
 *   1. Extend LANDING_PAGE_BLOCK_TYPES in @workspace/db.
 *   2. Define a schema below with `type: z.literal("yourType")`.
 *   3. Add it to `BlockSchema`'s discriminatedUnion.
 *   4. Teach the public renderer + admin editor about the new shape.
 */

import { z } from "zod";
import { CARD_GRID_STYLES, COLLECTION_ITEM_KINDS, COLLECTION_LAYOUTS } from "@workspace/db/schema";

const HeroBlockSchema = z.object({
  type: z.literal("hero"),
  eyebrow: z.string().nullish(),
  title: z.string(),
  subtitle: z.string().nullish(),
  theme: z.enum(["nebula", "light"]).nullish(),
  imageUrl: z.string().nullish(),
});

const RichTextBlockSchema = z.object({
  type: z.literal("richText"),
  heading: z.string().nullish(),
  bodyHtml: z.string(),
});

const CardGridCardSchema = z.object({
  code: z.string().nullish(),
  title: z.string(),
  description: z.string().nullish(),
  level: z.string().nullish(),
  url: z.string().nullish(),
  source: z.string().nullish(),
});

const CardGridBlockSchema = z.object({
  type: z.literal("cardGrid"),
  heading: z.string().nullish(),
  intro: z.string().nullish(),
  // Absent → "standard", so pages stored before this setting look unchanged.
  cardStyle: z.enum(CARD_GRID_STYLES).nullish(),
  cards: z.array(CardGridCardSchema),
});

const CtaButtonSchema = z.object({
  label: z.string(),
  href: z.string(),
  variant: z.enum(["primary", "secondary"]).optional(),
});

// Shared photo reference used by the editorial blocks below. `url` is either
// a bundled static path (e.g. /images/tribal/city-conversation.jpg — the
// public renderer upgrades known paths to responsive AVIF/WebP/JPEG sets) or
// a media-library URL. Focal point is a percentage pair used for
// `object-position` so crops keep the subject in frame at every breakpoint.
const nonEmpty = (label: string) =>
  z.string().trim().min(1, `${label} is required`);

const BlockImageSchema = z.object({
  url: nonEmpty("Image URL"),
  alt: z.string(),
  focalX: z.number().min(0).max(100).nullish(),
  focalY: z.number().min(0).max(100).nullish(),
});

// Meaningful photos (hero, media/text) must describe themselves; dividers
// are decorative and may use an empty alt.
const DescribedImageSchema = BlockImageSchema.extend({
  alt: nonEmpty("Image alt text"),
});

const CtaBlockSchema = z.object({
  type: z.literal("cta"),
  heading: z.string(),
  body: z.string().nullish(),
  buttons: z.array(CtaButtonSchema),
  theme: z.enum(["nebula", "light"]).nullish(),
  // Optional quiet background photo (decorative). Absent → unchanged look.
  backgroundImage: BlockImageSchema.nullish(),
});

const SplitHeroBlockSchema = z.object({
  type: z.literal("splitHero"),
  eyebrow: z.string().nullish(),
  title: nonEmpty("Hero title"),
  subtitle: z.string().nullish(),
  buttons: z.array(CtaButtonSchema).max(3),
  image: DescribedImageSchema,
});

const MediaTextBlockSchema = z.object({
  type: z.literal("mediaText"),
  eyebrow: z.string().nullish(),
  heading: nonEmpty("Section heading"),
  bodyHtml: z.string(),
  image: DescribedImageSchema,
  imageSide: z.enum(["left", "right"]).nullish(),
  theme: z.enum(["dark", "light", "tint"]).nullish(),
  buttons: z.array(CtaButtonSchema).max(3).nullish(),
});

const DiagramStepSchema = z.object({
  title: nonEmpty("Step title"),
  description: z.string().nullish(),
});

const GovernanceDiagramBlockSchema = z.object({
  type: z.literal("governanceDiagram"),
  eyebrow: z.string().nullish(),
  heading: nonEmpty("Diagram heading"),
  intro: z.string().nullish(),
  inputs: z.array(nonEmpty("Input label")).min(1).max(4),
  steps: z.array(DiagramStepSchema).min(2).max(6),
  feedbackLabel: nonEmpty("Feedback loop label"),
  guardrailsLabel: z.string().nullish(),
  guardrails: z.array(nonEmpty("Guardrail label")).min(1).max(6),
  caption: nonEmpty("Diagram caption"),
});

const RolesEcosystemBlockSchema = z.object({
  type: z.literal("rolesEcosystem"),
  eyebrow: z.string().nullish(),
  heading: nonEmpty("Diagram heading"),
  intro: z.string().nullish(),
  centerLabel: nonEmpty("Centre label"),
  centerDescription: z.string().nullish(),
  roles: z.array(z.object({
    title: nonEmpty("Role title"),
    description: z.string().nullish(),
  })).min(3).max(6),
  caption: nonEmpty("Diagram caption"),
});

const MethodJourneyBlockSchema = z.object({
  type: z.literal("methodJourney"),
  eyebrow: z.string().nullish(),
  heading: nonEmpty("Section heading"),
  intro: z.string().nullish(),
  steps: z.array(z.object({
    code: z.string().nullish(),
    title: nonEmpty("Stage name"),
    description: z.string().nullish(),
  })).min(2).max(6),
  throughline: z.string().nullish(),
  theme: z.enum(["dark", "light"]).nullish(),
});

const ImageDividerBlockSchema = z.object({
  type: z.literal("imageDivider"),
  image: BlockImageSchema,
  height: z.enum(["sm", "md", "lg"]).nullish(),
  caption: z.string().nullish(),
});

const ImageBlockSchema = z.object({
  type: z.literal("image"),
  url: z.string(),
  alt: z.string().nullish(),
  caption: z.string().nullish(),
});

const FaqItemSchema = z.object({ q: z.string(), a: z.string() });

const FaqBlockSchema = z.object({
  type: z.literal("faq"),
  heading: z.string().nullish(),
  items: z.array(FaqItemSchema),
});

export const CollectionItemSchema = z
  .object({
    kind: z.enum(COLLECTION_ITEM_KINDS),
    refId: z.string().min(1).max(100).nullish(),
    title: z.string().max(300).nullish(),
    description: z.string().max(2000).nullish(),
    imageUrl: z.string().max(2000).nullish(),
    url: z.string().max(2000).nullish(),
    label: z.string().max(60).nullish(),
  })
  .superRefine((item, ctx) => {
    if (item.kind === "external") {
      if (!item.url?.trim()) {
        ctx.addIssue({ code: "custom", message: "Outside links need a URL", path: ["url"] });
      }
      if (!item.title?.trim()) {
        ctx.addIssue({ code: "custom", message: "Outside links need a title", path: ["title"] });
      }
    } else if (!item.refId) {
      ctx.addIssue({ code: "custom", message: "Library items need a refId", path: ["refId"] });
    }
  });

const CollectionBlockSchema = z.object({
  type: z.literal("collection"),
  variant: z.enum(["library", "insights"]).optional(),
  viewAll: z.object({
    enabled: z.boolean(),
    label: z.string().max(120).nullish(),
    url: z.string().trim().max(2000).refine(
      (url) => {
        if (!url) return true;
        if (/[\\\s\u0000-\u001f]/.test(url)) return false;
        if (/^\/(?!\/)/.test(url)) return true;
        if (!/^https?:\/\//i.test(url)) return false;
        try { return Boolean(new URL(url).hostname); } catch { return false; }
      },
      "Use a site path starting with / or an http(s) URL",
    ).nullish(),
  }).nullish(),
  key: z.string().min(1).max(64),
  heading: z.string().nullish(),
  intro: z.string().nullish(),
  layout: z.enum(COLLECTION_LAYOUTS),
  items: z.array(CollectionItemSchema).max(200),
});

// Keep save failures actionable; flatten() alone loses block/item positions.
export function formatLandingPageValidationError(error: z.ZodError): string {
  const messages = error.issues.slice(0, 5).map((issue) => {
    const path: string[] = [];
    for (let i = 0; i < issue.path.length; i++) {
      const part = issue.path[i];
      const next = issue.path[i + 1];
      if ((part === "blocks" || part === "items") && typeof next === "number") {
        path.push(`${part === "blocks" ? "Block" : "item"} ${next + 1}`);
        i++;
      } else {
        path.push(typeof part === "number" ? String(part + 1) : String(part));
      }
    }
    return `${path.length ? `${path.join(", ")}: ` : ""}${issue.message}`;
  });
  return `Invalid page — ${messages.join("; ")}${error.issues.length > 5 ? "; more fields need attention" : ""}`;
}

export const StructuralBlockSchema = z.discriminatedUnion("type", [
  HeroBlockSchema,
  RichTextBlockSchema,
  CardGridBlockSchema,
  CtaBlockSchema,
  ImageBlockSchema,
  FaqBlockSchema,
  CollectionBlockSchema,
  SplitHeroBlockSchema,
  MediaTextBlockSchema,
  GovernanceDiagramBlockSchema,
  RolesEcosystemBlockSchema,
  MethodJourneyBlockSchema,
  ImageDividerBlockSchema,
]);

// Zod 3 discriminated unions need plain objects; cross-field rules run
// after choosing the block type so item errors keep their exact paths.
export const BlockSchema = StructuralBlockSchema.and(
  z.object({ hidden: z.boolean().optional() }),
).superRefine((block, ctx) => {
  if (block.type === "collection" && block.variant === "insights") {
    block.items.forEach((item, index) => {
      if (item.kind !== "post") ctx.addIssue({
        code: "custom",
        message: "Insights collections only accept Insights posts",
        path: ["items", index, "kind"],
      });
    });
  }
});

export type LandingPageBlockInput = z.infer<typeof BlockSchema>;
