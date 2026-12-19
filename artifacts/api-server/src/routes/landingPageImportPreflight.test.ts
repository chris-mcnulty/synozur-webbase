/**
 * Release preflight for landing-page imports: an export that needs section
 * types or bundled photos this code release lacks must be refused with a
 * plain "needs a newer site release" message naming what's missing.
 *
 * Run with:
 *   pnpm --filter @workspace/api-server run test:landing-page-import-preflight
 */

import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LANDING_PAGE_BLOCK_TYPES } from "@workspace/db/schema";

import {
  KNOWN_BLOCK_TYPES,
  NEEDS_NEWER_RELEASE_CODE,
  createBundledImageProbe,
  describePreflightFailure,
  preflightLandingPageImport,
} from "./landingPageImportPreflight";

const body = (blocks: unknown[], extra: Record<string, unknown> = {}) => ({
  format: "synozur-landing-page",
  version: 1,
  page: { slug: "x", title: "X", status: "draft", blocks, ...extra },
});

const allExist = () => true;

test("known block types match the shared db block-type list", () => {
  assert.deepEqual([...KNOWN_BLOCK_TYPES].sort(), [...LANDING_PAGE_BLOCK_TYPES].sort());
});

test("a page using only known block types passes", () => {
  const result = preflightLandingPageImport(
    body([{ type: "hero", title: "Hi" }, { type: "richText", bodyHtml: "" }]),
    allExist,
  );
  assert.equal(describePreflightFailure(result), null);
});

test("unknown block types are listed once each, sorted", () => {
  const result = preflightLandingPageImport(
    body([
      { type: "hero", title: "Hi" },
      { type: "timeline" },
      { type: "quoteWall" },
      { type: "timeline" },
    ]),
    allExist,
  );
  assert.deepEqual(result.missingBlockTypes, ["quoteWall", "timeline"]);
  const failure = describePreflightFailure(result);
  assert.ok(failure);
  assert.equal(failure.code, NEEDS_NEWER_RELEASE_CODE);
  assert.match(failure.error, /^This page needs a newer site release/);
  assert.match(failure.error, /quoteWall, timeline/);
  assert.match(failure.error, /Nothing was saved/);
});

test("missing bundled images are flagged, including nested and page-level fields", () => {
  const present = new Set(["/images/tribal/city-conversation.jpg"]);
  const result = preflightLandingPageImport(
    body(
      [
        {
          type: "splitHero",
          title: "T",
          buttons: [],
          image: { url: "/images/tribal/city-conversation.jpg?v=2", alt: "a" },
        },
        {
          type: "cta",
          heading: "H",
          buttons: [],
          backgroundImage: { url: "/images/tribal/night-sky.jpg", alt: "" },
        },
        { type: "image", url: "https://cdn.example.com/x.jpg" },
        { type: "image", url: "/api/storage/objects/abc" },
      ],
      { heroImage: "/images/tribal/missing-hero.jpg", ogImageUrl: null },
    ),
    (p) => present.has(p),
  );
  assert.deepEqual(result.missingBlockTypes, []);
  assert.deepEqual(result.missingImages, [
    "/images/tribal/missing-hero.jpg",
    "/images/tribal/night-sky.jpg",
  ]);
  const failure = describePreflightFailure(result);
  assert.ok(failure);
  assert.match(failure.error, /newer site release/);
  assert.match(failure.error, /night-sky\.jpg/);
});

test("bundled images embedded in richText and mediaText HTML are checked", () => {
  const present = new Set(["/images/tribal/computer-lab.jpg"]);
  const result = preflightLandingPageImport(
    body([
      {
        type: "richText",
        bodyHtml:
          '<p>Intro</p><img src="/images/tribal/computer-lab.jpg" alt="ok">' +
          "<img src='/images/tribal/gone-rich.jpg?v=1' alt='x'>" +
          '<img src="https://cdn.example.com/images/remote.jpg" alt="remote">',
      },
      {
        type: "mediaText",
        heading: "H",
        image: { url: "/images/tribal/computer-lab.jpg", alt: "lab" },
        bodyHtml:
          '<picture><source srcset="/images/tribal/gone-media-640.webp 640w, /images/tribal/computer-lab.jpg 1600w"></picture>' +
          '<div style="background:url(/images/tribal/gone-bg.jpg)"></div>',
      },
    ]),
    (p) => present.has(p),
  );
  assert.deepEqual(result.missingImages, [
    "/images/tribal/gone-bg.jpg",
    "/images/tribal/gone-media-640.webp",
    "/images/tribal/gone-rich.jpg",
  ]);
  const failure = describePreflightFailure(result);
  assert.ok(failure);
  assert.match(failure.error, /^This page needs a newer site release/);
  assert.match(failure.error, /Nothing was saved/);
});

test("HTML with only present bundled images passes", () => {
  const result = preflightLandingPageImport(
    body([
      { type: "richText", bodyHtml: '<img src="/images/a.jpg" alt="a">' },
      {
        type: "mediaText",
        heading: "H",
        image: { url: "/images/a.jpg", alt: "a" },
        bodyHtml: '<p><img src="/images/a.jpg" alt="a"></p>',
      },
    ]),
    (p) => p === "/images/a.jpg",
  );
  assert.equal(describePreflightFailure(result), null);
});

test("path traversal under /images is always flagged", () => {
  const result = preflightLandingPageImport(
    body([{ type: "image", url: "/images/../../etc/passwd" }]),
    allExist,
  );
  assert.deepEqual(result.missingImages, ["/images/../../etc/passwd"]);
});

test("image check is skipped when the asset directory can't be located", () => {
  const result = preflightLandingPageImport(
    body([{ type: "image", url: "/images/nope.jpg" }]),
    null,
  );
  assert.deepEqual(result.missingImages, []);
});

test("malformed bodies produce no preflight findings (schema parse reports them)", () => {
  assert.equal(describePreflightFailure(preflightLandingPageImport(null, allExist)), null);
  assert.equal(
    describePreflightFailure(preflightLandingPageImport({ page: { blocks: "x" } }, allExist)),
    null,
  );
});

test("filesystem probe finds files under the public site directory", () => {
  const root = mkdtempSync(join(tmpdir(), "lp-preflight-"));
  mkdirSync(join(root, "artifacts/synozur/public/images/tribal"), { recursive: true });
  writeFileSync(join(root, "artifacts/synozur/public/images/tribal/a.jpg"), "x");
  const probe = createBundledImageProbe(root);
  assert.ok(probe);
  assert.equal(probe("/images/tribal/a.jpg"), true);
  assert.equal(probe("/images/tribal/b.jpg"), false);
  assert.equal(probe("/images/tribal"), false);
  assert.equal(createBundledImageProbe(join(root, "nowhere")), null);
});

test("filesystem probe resolves the real repo's bundled Tribal photos", () => {
  const probe = createBundledImageProbe();
  assert.ok(probe, "public site image directory should be found from the api-server cwd");
  assert.equal(probe("/images/tribal/city-conversation.jpg"), true);
});

test("a statistic-style card grid passes on this release", () => {
  const result = preflightLandingPageImport(
    body([{ type: "cardGrid", cardStyle: "statistic", cards: [{ code: "73%", title: "T" }] }]),
    allExist,
  );
  assert.deepEqual(result.missingSettings, []);
  assert.equal(describePreflightFailure(result), null);
});

test("unknown settings on known section types are reported, not silently dropped", () => {
  const result = preflightLandingPageImport(
    body([
      // A field an older release doesn't know (it would be stripped on save).
      { type: "cardGrid", columns: 4, cards: [{ title: "T", badgeColor: "red" }] },
      // A choice an older release doesn't list.
      { type: "cardGrid", cardStyle: "comparison", cards: [] },
      // Explicit nulls carry nothing to lose.
      { type: "hero", title: "Hi", futureField: null },
    ]),
    allExist,
  );
  assert.deepEqual(result.missingBlockTypes, []);
  assert.deepEqual(result.missingSettings, [
    "cardGrid.cardStyle = \"comparison\"",
    "cardGrid.cards.badgeColor",
    "cardGrid.columns",
  ]);
  const failure = describePreflightFailure(result);
  assert.ok(failure);
  assert.equal(failure.code, NEEDS_NEWER_RELEASE_CODE);
  assert.match(failure.error, /^This page needs a newer site release/);
  assert.match(failure.error, /section settings this site doesn't support yet/);
  assert.match(failure.error, /cardGrid\.columns/);
  assert.match(failure.error, /Nothing was saved/);
});

test("collection items with refinements are walked for unknown settings", () => {
  const result = preflightLandingPageImport(
    body([{ type: "collection", key: "k", layout: "cards",
      items: [{ kind: "external", url: "https://x.test", title: "X", pinned: true }] }]),
    allExist,
  );
  assert.deepEqual(result.missingSettings, ["collection.items.pinned"]);
});
