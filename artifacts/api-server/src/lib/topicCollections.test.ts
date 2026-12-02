/**
 * Topic collections — resolution + visibility contract.
 *
 * Pure tests (no DB): `resolveItem` merges overrides over the source and
 * hides anything that isn't publicly visible; `CollectionItemSchema`
 * enforces the external-link / library-item shapes.
 *
 * Run with:
 *   pnpm --filter @workspace/api-server run test:topic-collections
 */

import test from "node:test";
import assert from "node:assert/strict";

import { documentTypeLabel, resolveItem, type SourceSummary } from "./topicCollections";
import { BlockSchema, CollectionItemSchema, formatLandingPageValidationError } from "../routes/landingPagesSchema";
import { z } from "zod";
import { landingPageBlockText, renderLandingPageBlocksHtml } from "./landingPageContent";
import type { CollectionBlock } from "@workspace/db";

const ID = "a201a894-38b9-416c-b09b-200a132b9cbd";

test("document labels honor every CMS document type", () => {
  assert.equal(documentTypeLabel("whitepaper"), "White paper");
  assert.equal(documentTypeLabel("ebook"), "eBook");
  assert.equal(documentTypeLabel("guide"), "Guide");
  assert.equal(documentTypeLabel("report"), "Report");
});

test("document labels reach collection cards unless an editor overrides them", () => {
  for (const docType of ["whitepaper", "ebook", "guide", "report"] as const) {
    const source = src({ typeLabel: documentTypeLabel(docType) });
    for (const label of [undefined, "", "   "]) {
      assert.equal(
        resolveItem({ kind: "white_paper", refId: ID, label }, source).typeLabel,
        documentTypeLabel(docType),
      );
    }
    assert.equal(
      resolveItem({ kind: "white_paper", refId: ID, label: "Worksheet" }, source).typeLabel,
      "Worksheet",
    );
  }
});

function src(overrides: Partial<SourceSummary> = {}): Map<string, SourceSummary> {
  const s: SourceSummary = {
    kind: "white_paper",
    id: ID,
    title: "Where the Operating Model Meets the Budget",
    description: "FinOps for AI.",
    imageUrl: "/api/storage/hero.jpg",
    url: "/white-papers/where-the-operating-model-meets-the-budget",
    external: false,
    typeLabel: "White paper",
    visible: true,
    status: "published",
    ...overrides,
  };
  return new Map([[`white_paper:${ID}`, s]]);
}

test("linked item takes title/description/image/url from its source", () => {
  const r = resolveItem({ kind: "white_paper", refId: ID }, src());
  assert.equal(r.title, "Where the Operating Model Meets the Budget");
  assert.equal(r.description, "FinOps for AI.");
  assert.equal(r.imageUrl, "/api/storage/hero.jpg");
  assert.equal(r.url, "/white-papers/where-the-operating-model-meets-the-budget");
  assert.equal(r.typeLabel, "White paper");
  assert.equal(r.visible, true);
});

test("non-blank overrides replace source values; blank overrides don't", () => {
  const r = resolveItem(
    { kind: "white_paper", refId: ID, title: "Custom title", description: "   ", label: "Paper" },
    src(),
  );
  assert.equal(r.title, "Custom title");
  assert.equal(r.description, "FinOps for AI.");
  assert.equal(r.typeLabel, "Paper");
  // URL is never overridable for linked items.
  assert.equal(r.url, "/white-papers/where-the-operating-model-meets-the-budget");
});

test("unpublished source is hidden until published", () => {
  const r = resolveItem({ kind: "white_paper", refId: ID }, src({ visible: false, status: "draft" }));
  assert.equal(r.visible, false);
  assert.equal(r.status, "draft");
});

test("missing source is hidden and flagged", () => {
  const r = resolveItem({ kind: "post", refId: ID }, src());
  assert.equal(r.visible, false);
  assert.equal(r.missing, true);
});

test("outside link is visible with title + URL and opens externally", () => {
  const r = resolveItem(
    { kind: "external", title: "Podcast on Spotify", url: "https://open.spotify.com/x" },
    new Map(),
  );
  assert.equal(r.visible, true);
  assert.equal(r.external, true);
  assert.equal(r.typeLabel, "External");
});

test("schema: outside links need url + title; library items need refId", () => {
  assert.equal(CollectionItemSchema.safeParse({ kind: "external", title: "x" }).success, false);
  assert.equal(CollectionItemSchema.safeParse({ kind: "external", url: "https://a" }).success, false);
  assert.equal(CollectionItemSchema.safeParse({ kind: "post" }).success, false);
  assert.equal(CollectionItemSchema.safeParse({ kind: "post", refId: ID }).success, true);
  assert.equal(CollectionItemSchema.safeParse({ kind: "podcast", refId: ID }).success, false);
});

test("save errors identify the block, item, and missing outside-link title", () => {
  const result = z.object({ blocks: z.array(BlockSchema) }).safeParse({
    blocks: [
      { type: "hero", title: "FinOps for AI" },
      {
        type: "collection", key: "interactives", layout: "cards",
        items: [{ kind: "external", url: "https://example.com/decisions", title: "   " }],
      },
    ],
  });
  assert.equal(result.success, false);
  if (!result.success) {
    assert.match(
      formatLandingPageValidationError(result.error),
      /Block 2, item 1, title: Outside links need a title/,
    );
  }
});

test("outside links save with a title and preserve the Decision tool label", () => {
  const result = CollectionItemSchema.safeParse({
    kind: "external", url: "/decisions", title: "AI Control Decisions", label: "Decision tool",
  });
  assert.equal(result.success, true);
  if (result.success) assert.equal(result.data.label, "Decision tool");
});

test("outside-link validation points at the missing URL and title fields", () => {
  const result = CollectionItemSchema.safeParse({ kind: "external", url: "", title: "" });
  assert.equal(result.success, false);
  if (!result.success) {
    assert.deepEqual(result.error.issues.map((i) => i.path), [["url"], ["title"]]);
  }
});

test("schema: collection block validates layout and items", () => {
  const ok = BlockSchema.safeParse({
    type: "collection",
    key: "k1",
    layout: "gallery",
    items: [{ kind: "white_paper", refId: ID }],
  });
  assert.equal(ok.success, true);
  const bad = BlockSchema.safeParse({ type: "collection", key: "k1", layout: "carousel", items: [] });
  assert.equal(bad.success, false);
});

test("schema: hero accepts an optional header image", () => {
  const r = BlockSchema.safeParse({ type: "hero", title: "T", imageUrl: "/api/storage/x.jpg" });
  assert.equal(r.success, true);
});

const collection: CollectionBlock = {
  type: "collection", key: "insights", layout: "cards", items: [],
};

test("schema: Insights accepts posts only, while library and legacy blocks accept all kinds", () => {
  for (const variant of [undefined, "library", "insights"] as const) {
    for (const item of [
      { kind: "post", refId: ID },
      { kind: "white_paper", refId: ID },
      { kind: "external", title: "Outside", url: "https://example.com" },
    ]) {
      const result = BlockSchema.safeParse({ ...collection, variant, items: [item] });
      assert.equal(result.success, variant !== "insights" || item.kind === "post");
      if (!result.success) assert.deepEqual(result.error.issues[0].path, ["items", 0, "kind"]);
    }
  }
  assert.equal(BlockSchema.safeParse({ ...collection, variant: "latest" }).success, false);
});

test("schema: view-all settings round trip for both variants and old payloads remain unchanged", () => {
  assert.deepEqual(BlockSchema.parse(collection), collection);
  for (const variant of ["library", "insights"] as const) {
    for (const url of [undefined, null, "", "/insights", "/library?kind=insight", "https://example.com/blog"]) {
      const input = { ...collection, variant, viewAll: { enabled: true, label: "Browse articles", url } };
      assert.deepEqual(BlockSchema.parse(input), input);
    }
    assert.equal(BlockSchema.safeParse({ ...collection, variant, viewAll: { enabled: false } }).success, true);
  }
  for (const viewAll of [
    { enabled: "true" }, { enabled: true, label: "x".repeat(121) },
    ...["javascript:alert(1)", "data:text/html,hi", "//outside.test", "/\\outside.test", "https://", "https://a.test/\nx", "relative-path"]
      .map((url) => ({ enabled: true, url })),
    { enabled: true, url: "/".repeat(2001) },
  ]) assert.equal(BlockSchema.safeParse({ ...collection, viewAll }).success, false);
});

test("Insights posts retain the shared visibility and override rules", () => {
  for (const visible of [true, false]) {
    const source: SourceSummary = {
      ...src().values().next().value!, kind: "post", url: "/insights/example",
      typeLabel: "Insight", visible, status: visible ? "published" : "draft",
    };
    const result = resolveItem({ kind: "post", refId: ID, title: "Hand-picked" }, new Map([[`post:${ID}`, source]]));
    assert.equal(result.visible, visible);
    assert.equal(result.title, "Hand-picked");
    assert.equal(result.url, "/insights/example");
  }
});

test("crawler HTML includes enabled view-all links in every layout, including empty sections", () => {
  for (const layout of ["cards", "gallery", "list"] as const) {
    const block: CollectionBlock = { ...collection, layout, variant: "insights", viewAll: { enabled: true } };
    const html = renderLandingPageBlocksHtml([block], "https://example.com", "Landing");
    assert.match(html, /<a href="https:\/\/example.com\/insights">View all Insights<\/a>/);
    assert.deepEqual(landingPageBlockText(block), ["View all Insights"]);
    const custom = renderLandingPageBlocksHtml([{
      ...block, variant: "library", viewAll: { enabled: true, label: "More & better", url: "https://other.test/?a=1&b=2" },
    }], "https://example.com", "Landing");
    assert.match(custom, /href="https:\/\/other.test\/\?a=1&amp;b=2">More &amp; better<\/a>/);
  }
  for (const viewAll of [undefined, null, { enabled: false, label: "Hidden link", url: "/insights" }]) {
    const html = renderLandingPageBlocksHtml([{ ...collection, heading: "Resources", viewAll }], "https://example.com", "Landing");
    assert.match(html, /<section><h2>Resources<\/h2><\/section>/);
    assert.doesNotMatch(html, /<a /);
  }
});
