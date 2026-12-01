import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { existsSync } from "node:fs";
import { BlockSchema, type LandingPageBlockInput } from "../routes/landingPagesSchema";
import { landingPageText, renderLandingPageBlocksHtml } from "./landingPageContent";
import type { LandingPageBlock } from "@workspace/db";

const page = JSON.parse(
  readFileSync(new URL("../content/tribal-first-nations.dev.json", import.meta.url), "utf8"),
) as {
  slug: string;
  title: string;
  seoTitle: string;
  seoDescription: string;
  blocks: LandingPageBlockInput[];
};

test("tribal landing-page content satisfies the existing CMS block contract", () => {
  assert.equal(page.slug, "tribal-first-nations");
  assert.equal(page.title, "Tribal Nations & First Nations");
  assert.ok(page.seoTitle.endsWith(" | The Synozur Alliance"));
  assert.ok(page.seoDescription.length > 0 && page.seoDescription.length <= 160);
  for (const block of page.blocks) {
    assert.equal(BlockSchema.safeParse(block).success, true, block.type);
  }
  assert.equal(page.blocks[0]!.type, "splitHero");
  assert.equal(page.blocks.at(-1)!.type, "cta");
});

test("release CTAs preserve the corrected production booking URL and Champion System anchor", () => {
  const buttons = page.blocks.flatMap((block) =>
    block.type === "cta" || block.type === "splitHero" ? block.buttons
      : block.type === "mediaText" ? block.buttons ?? [] : []);
  const primary = buttons.filter((button) => button.variant === "primary");
  assert.equal(primary.length, 3);
  assert.ok(primary.every((button) => button.href === "/start/tribal-nations-first-nations-workshop"));
  const secondary = buttons.find((button) => button.label === "Explore the Champion System");
  assert.equal(secondary?.href, "#one-system-capability-built-within-your-nation");
  assert.ok(page.blocks.some((block) => "heading" in block &&
    block.heading === "One system. Capability built within your Nation."));
});

test("content preserves the approved audiences, method and existing perspective", () => {
  const hero = page.blocks.find((block) => block.type === "splitHero");
  assert.ok(hero?.type === "splitHero");
  assert.equal(hero.title, "Build trusted AI capability. Governed by your Nation.");
  assert.match(hero.subtitle ?? "", /U\.S\. Tribal Nations and Canadian First Nations/);
  const method = page.blocks.find((block) => block.type === "methodJourney");
  assert.ok(method?.type === "methodJourney");
  assert.equal(method.heading, "From shared understanding to sustained capability.");
  assert.deepEqual(method.steps.map((s) => s.title), ["Assess", "Define", "Deliver", "Outcomes"]);
  const urls = page.blocks.flatMap((block) => block.type === "cardGrid" ? block.cards.map((card) => card.url) : []);
  assert.ok(urls.includes("https://www.synozur.com/insights/tribal-nations-ai-and-the-sovereignty-question"));
});

test("approved Champion roles and partnership offers replace the Sprint-only journey", () => {
  const roles = page.blocks.find((b) => b.type === "rolesEcosystem");
  assert.ok(roles?.type === "rolesEcosystem");
  assert.equal(roles.heading, "Five roles that support local capability");
  assert.equal(roles.centerLabel, "Nation Priorities");
  assert.match(roles.caption, /not prescribed job titles/);
  assert.deepEqual(roles.roles.map((c) => c.title), [
    "Community Vision Holder", "Relationship Steward", "Capacity Builder", "Solution Creator", "Trusted Voice",
  ]);
  const offers = page.blocks.find((b) => b.type === "cardGrid" && b.heading === "A starting point shaped around your context.");
  assert.ok(offers?.type === "cardGrid");
  assert.deepEqual(offers.cards.map((c) => c.title), [
    "Context Session + Champion Readout", "Champion Module inside the AI & North Star Sprint",
    "Aurora™", "Champion Sustain + License & Certify",
  ]);
  assert.doesNotMatch(JSON.stringify(page), /skeptics converted|investment firm|PE-backed|EBITDA|four to six|4–6-week/i);
});

test("booking is an initial conversation, with separate assessment and unique approved metadata", () => {
  const booking = JSON.parse(readFileSync(new URL("../content/tribal-context-conversation.json", import.meta.url), "utf8"));
  assert.equal(booking.title, "Tribal Nations & First Nations — Context Conversation");
  assert.match(booking.descriptionHtml, /scoped separately and is not included simply by booking/);
  assert.match(booking.descriptionHtml, /any available Synozur adviser/);
  assert.doesNotMatch(booking.descriptionHtml, /style=|class=|<script|free consultation|skeptics converted|investment firm/i);
  assert.ok(booking.seoTitle.endsWith(" | The Synozur Alliance"));
  assert.ok(booking.seoDescription.length <= 160);
  assert.equal(booking.ogImageUrl, "/og/tribal-first-nations-context-conversation.jpg");
});

test("release files exactly match approved content and never include calendar/visibility writes", () => {
  const fixture = JSON.parse(readFileSync(new URL("../content/tribal-first-nations.dev.json", import.meta.url), "utf8"));
  const { slug: _slug, ...approved } = fixture;
  const patch = JSON.parse(readFileSync(new URL("../../../../release-files/tribal-first-nations.landing-page.json", import.meta.url), "utf8"));
  assert.deepEqual(patch, approved);
  const booking = JSON.parse(readFileSync(new URL("../content/tribal-context-conversation.json", import.meta.url), "utf8"));
  const bookingPatch = JSON.parse(readFileSync(new URL("../../../../release-files/tribal-context-conversation.booking.json", import.meta.url), "utf8"));
  assert.deepEqual(bookingPatch, booking);
  for (const content of [patch, bookingPatch]) {
    for (const key of ["id", "status", "active", "heroImage", "force", "msBusinessId", "msDefaultServiceId", "embedUrl", "slug"]) {
      assert.equal(key in content, false, `unexpected protected field ${key}`);
    }
  }
});

test("redesign follows the nine-part structure with the approved diagrams", () => {
  const types = page.blocks.map((b) => b.type);
  assert.deepEqual(types.slice(0, 6), [
    "splitHero", "richText", "governanceDiagram", "mediaText", "rolesEcosystem", "methodJourney",
  ]);
  const gov = page.blocks.find((b) => b.type === "governanceDiagram");
  assert.ok(gov?.type === "governanceDiagram");
  assert.equal(gov.heading, "Your Nation defines the boundaries.");
  assert.deepEqual(gov.inputs, ["Nation-selected authority", "Community input"]);
  assert.deepEqual(gov.steps.map((s) => s.title), ["Priorities & boundaries", "AI oversight", "Authorized use", "Outcomes & review"]);
  assert.deepEqual(gov.guardrails, ["Human oversight", "Data access", "Consent", "Accountability"]);
  assert.equal(gov.caption, "Illustrative model—decision rights and participation are defined with each Nation.");
  assert.ok(page.blocks.some((b) => b.type === "mediaText" && b.heading === "What we can measure together"));
  const closing = page.blocks.at(-1);
  assert.ok(closing?.type === "cta" && closing.backgroundImage?.url === "/images/tribal/night-sky.jpg");
  assert.equal(types.filter((t) => t === "imageDivider").length, 1);
});

test("photos are bundled responsive assets and the excluded photo stays out", () => {
  const json = JSON.stringify(page);
  assert.doesNotMatch(json, /1298002320|602859194|storage\.googleapis|\/api\/storage/);
  const urls = [...json.matchAll(/"url":\s*"(\/images\/[^"]+)"/g)].map((m) => m[1]!);
  assert.equal(urls.length, 5);
  const manifest = JSON.parse(readFileSync(new URL("../../../synozur/src/lib/responsive-images.json", import.meta.url), "utf8"));
  for (const url of urls) {
    assert.ok(manifest[url], `missing responsive manifest entry for ${url}`);
    assert.ok(existsSync(new URL(`../../../synozur/public${url}`, import.meta.url)), url);
    for (const w of manifest[url].widths) {
      for (const ext of ["avif", "webp", "jpg"]) {
        assert.ok(existsSync(new URL(`../../../synozur/public${url.replace(/\.jpg$/, `-${w}.${ext}`)}`, import.meta.url)));
      }
    }
  }
  // The tablet photo stays a neutral conversation image — no clinical claims.
  assert.doesNotMatch(json, /clinic|patient|diagnos|healthcare|medical/i);
});

test("crawler and index text include every block's copy", () => {
  const blocks = page.blocks as LandingPageBlock[];
  const text = landingPageText(blocks);
  for (const phrase of ["Nation-selected authority", "Review informs priorities and participation",
    "Turns agreed priorities into practical tools", "Governance telemetry through Zenith", "Who governs the program?"]) {
    assert.ok(text.includes(phrase), phrase);
  }
  const html = renderLandingPageBlocksHtml(blocks, "https://www.synozur.com", page.title);
  assert.equal(html.match(/<h1>/g)?.length, 1);
  assert.match(html, /<h1>Build trusted AI capability\. Governed by your Nation\.<\/h1>/);
  assert.match(html, /href="https:\/\/www\.synozur\.com\/start\/tribal-nations-first-nations-workshop"/);
  assert.match(html, /<figcaption>Illustrative contribution roles/);
  assert.doesNotMatch(html, /<script/);
});
