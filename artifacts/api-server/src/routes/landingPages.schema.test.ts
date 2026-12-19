/**
 * Unit test for the landing-page block schema contract.
 *
 * The block payload is stored as JSONB and trusted by the public renderer
 * (`block.cards.map(...)`, `block.items.map(...)`, etc.). A malformed write
 * would crash a public URL on every visit, so the Create / Update / Import
 * routes validate every block against a `z.discriminatedUnion` before
 * persistence. This test pins that contract.
 *
 * No DB / Express boot — pure schema validation, so it's cheap to run on
 * every commit.
 *
 * Run with:
 *   pnpm --filter @workspace/api-server run test:landing-pages-schema
 */

import test from "node:test";
import assert from "node:assert/strict";

import { BlockSchema } from "./landingPagesSchema";

test("accepts a well-formed hero block", () => {
  const parsed = BlockSchema.safeParse({
    type: "hero",
    title: "Headline",
  });
  assert.equal(parsed.success, true);
});

test("accepts a card grid with an empty cards array", () => {
  // An editor adding a new card grid block lands here before any cards
  // exist; the renderer handles `cards.length === 0` gracefully, so the
  // schema must allow it.
  const parsed = BlockSchema.safeParse({
    type: "cardGrid",
    cards: [],
  });
  assert.equal(parsed.success, true);
});

test("rejects a card grid block without a cards array", () => {
  // Regression: previously the schema used `.passthrough()`, so a payload
  // missing `cards` would persist and then crash the renderer at
  // `block.cards.map(...)`. The discriminated union catches it here.
  const parsed = BlockSchema.safeParse({
    type: "cardGrid",
  });
  assert.equal(parsed.success, false);
});

test("rejects a card grid card without a title", () => {
  const parsed = BlockSchema.safeParse({
    type: "cardGrid",
    cards: [{ description: "no title" }],
  });
  assert.equal(parsed.success, false);
});

test("accepts a CTA with multiple buttons", () => {
  const parsed = BlockSchema.safeParse({
    type: "cta",
    heading: "Talk to us",
    buttons: [
      { label: "Contact", href: "/contact", variant: "primary" },
      { label: "Learn more", href: "https://example.com" },
    ],
  });
  assert.equal(parsed.success, true);
});

test("rejects a CTA button missing href", () => {
  const parsed = BlockSchema.safeParse({
    type: "cta",
    heading: "Talk to us",
    buttons: [{ label: "Contact" }],
  });
  assert.equal(parsed.success, false);
});

test("rejects an unknown block type", () => {
  const parsed = BlockSchema.safeParse({
    type: "carousel",
    items: [],
  });
  assert.equal(parsed.success, false);
});

test("rejects a richText block without bodyHtml", () => {
  const parsed = BlockSchema.safeParse({
    type: "richText",
    heading: "Section",
  });
  assert.equal(parsed.success, false);
});

test("accepts an FAQ with question/answer pairs", () => {
  const parsed = BlockSchema.safeParse({
    type: "faq",
    heading: "Common questions",
    items: [
      { q: "Why?", a: "Because." },
      { q: "How?", a: "Like this." },
    ],
  });
  assert.equal(parsed.success, true);
});

test("rejects an FAQ item missing the answer", () => {
  const parsed = BlockSchema.safeParse({
    type: "faq",
    items: [{ q: "Why?" }],
  });
  assert.equal(parsed.success, false);
});

test("accepts an image block with just a url", () => {
  const parsed = BlockSchema.safeParse({
    type: "image",
    url: "https://cdn.example.com/hero.png",
  });
  assert.equal(parsed.success, true);
});

test("rejects an image block without a url", () => {
  const parsed = BlockSchema.safeParse({
    type: "image",
    alt: "no url",
  });
  assert.equal(parsed.success, false);
});

// ─── Editorial blocks (split hero, media/text, diagrams, journey, divider) ──

const photo = { url: "/images/tribal/city-conversation.jpg", alt: "Two people talking", focalX: 60, focalY: 40 };

test("accepts a split hero with a described photo and up to three buttons", () => {
  const parsed = BlockSchema.safeParse({
    type: "splitHero",
    title: "Headline",
    buttons: [{ label: "Go", href: "/contact", variant: "primary" }],
    image: photo,
  });
  assert.equal(parsed.success, true);
});

test("rejects a split hero whose photo has no alt text", () => {
  const parsed = BlockSchema.safeParse({
    type: "splitHero",
    title: "Headline",
    buttons: [],
    image: { ...photo, alt: "  " },
  });
  assert.equal(parsed.success, false);
});

test("rejects a split hero with more than three buttons", () => {
  const b = { label: "x", href: "/" };
  const parsed = BlockSchema.safeParse({ type: "splitHero", title: "H", buttons: [b, b, b, b], image: photo });
  assert.equal(parsed.success, false);
});

test("rejects an out-of-range focal point", () => {
  const parsed = BlockSchema.safeParse({
    type: "mediaText",
    heading: "H",
    bodyHtml: "<p>x</p>",
    image: { ...photo, focalX: 140 },
  });
  assert.equal(parsed.success, false);
});

test("accepts a media/text block with theme and side", () => {
  const parsed = BlockSchema.safeParse({
    type: "mediaText",
    heading: "H",
    bodyHtml: "<p>x</p>",
    image: photo,
    imageSide: "left",
    theme: "dark",
  });
  assert.equal(parsed.success, true);
});

const governance = {
  type: "governanceDiagram",
  heading: "Your Nation defines the boundaries.",
  inputs: ["Nation priorities", "Community input"],
  steps: [{ title: "Define" }, { title: "Govern" }, { title: "Apply" }, { title: "Review" }],
  feedbackLabel: "Review informs priorities",
  guardrails: ["Data access", "Human oversight"],
  caption: "Caption",
};

test("accepts a governance diagram with editable labels", () => {
  assert.equal(BlockSchema.safeParse(governance).success, true);
});

test("rejects a governance diagram missing its caption or with one step", () => {
  assert.equal(BlockSchema.safeParse({ ...governance, caption: "" }).success, false);
  assert.equal(BlockSchema.safeParse({ ...governance, steps: [{ title: "Only" }] }).success, false);
  assert.equal(BlockSchema.safeParse({ ...governance, inputs: [] }).success, false);
});

test("roles ecosystem needs 3–6 titled roles", () => {
  const base = { type: "rolesEcosystem", heading: "H", centerLabel: "Centre", caption: "C" };
  const role = { title: "Role" };
  assert.equal(BlockSchema.safeParse({ ...base, roles: [role, role, role, role, role] }).success, true);
  assert.equal(BlockSchema.safeParse({ ...base, roles: [role, role] }).success, false);
  assert.equal(BlockSchema.safeParse({ ...base, roles: [role, role, { title: "" }] }).success, false);
});

test("method journey accepts four stages and rejects an unnamed stage", () => {
  const steps = ["Assess", "Define", "Deliver", "Outcomes"].map((title, i) => ({ code: `0${i + 1}`, title }));
  assert.equal(BlockSchema.safeParse({ type: "methodJourney", heading: "H", steps }).success, true);
  assert.equal(
    BlockSchema.safeParse({ type: "methodJourney", heading: "H", steps: [...steps, { title: " " }] }).success,
    false,
  );
});

test("image divider allows decorative empty alt but needs a url", () => {
  assert.equal(BlockSchema.safeParse({ type: "imageDivider", image: { url: "/x.jpg", alt: "" } }).success, true);
  assert.equal(BlockSchema.safeParse({ type: "imageDivider", image: { url: "", alt: "" } }).success, false);
});

test("cta keeps working without, and validates, a background image", () => {
  const cta = { type: "cta", heading: "H", buttons: [] };
  assert.equal(BlockSchema.safeParse(cta).success, true);
  assert.equal(BlockSchema.safeParse({ ...cta, backgroundImage: { url: "/x.jpg", alt: "" } }).success, true);
  assert.equal(BlockSchema.safeParse({ ...cta, backgroundImage: { url: "", alt: "" } }).success, false);
});

test("card grid card style defaults to standard and accepts statistic", () => {
  const grid = { type: "cardGrid", cards: [{ code: "73%", title: "Of firms moved budget" }] };
  // Absent (pages stored before the setting existed) stays valid.
  assert.equal(BlockSchema.safeParse(grid).success, true);
  assert.equal(BlockSchema.safeParse({ ...grid, cardStyle: null }).success, true);
  assert.equal(BlockSchema.safeParse({ ...grid, cardStyle: "standard" }).success, true);
  const parsed = BlockSchema.safeParse({ ...grid, cardStyle: "statistic" });
  assert.equal(parsed.success, true);
  // The setting must survive the parse used on save / import (not be stripped).
  assert.equal(parsed.success && parsed.data.type === "cardGrid" && parsed.data.cardStyle, "statistic");
  assert.equal(BlockSchema.safeParse({ ...grid, cardStyle: "comparison" }).success, false);
});
