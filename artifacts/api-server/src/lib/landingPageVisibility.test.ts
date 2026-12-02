import test from "node:test";
import assert from "node:assert/strict";
import { BlockSchema } from "../routes/landingPagesSchema";
import { resolveBlocksForPublic } from "./topicCollections";
import { landingPageText, renderLandingPageBlocksHtml } from "./landingPageContent";
import type { LandingPageBlock } from "@workspace/db";

const visible: LandingPageBlock = { type: "richText", heading: "Visible section", bodyHtml: "<p>Public copy</p>" };
const hidden: LandingPageBlock = { ...visible, heading: "Secret section", bodyHtml: "<p>Hidden copy</p>", hidden: true };

test("visibility survives save validation and JSON export/import without changing content", () => {
  for (const hidden of [undefined, false, true]) {
    const block: LandingPageBlock = { ...visible, ...(hidden === undefined ? {} : { hidden }) };
    assert.deepEqual(BlockSchema.parse(JSON.parse(JSON.stringify(block))), block);
  }
  assert.equal(BlockSchema.safeParse({ ...visible, hidden: "true" }).success, false);
});

test("public payload excludes hidden sections without mutating the editor's blocks", async () => {
  const blocks: LandingPageBlock[] = [hidden, visible, { ...visible, hidden: false }];
  const before = JSON.stringify(blocks);
  assert.deepEqual(await resolveBlocksForPublic(blocks), [visible, { ...visible, hidden: false }]);
  assert.equal(JSON.stringify(blocks), before);
  assert.deepEqual(await resolveBlocksForPublic([hidden]), []);
});

test("hidden collections are removed before item resolution", async () => {
  assert.deepEqual(await resolveBlocksForPublic([{
    type: "collection", hidden: true, key: "private", layout: "cards",
    items: [{ kind: "external", title: "Unreleased", url: "https://example.com/private" }],
  }]), []);
});

test("crawler HTML and AI text omit hidden copy; Show restores it", () => {
  const blocks = [hidden, visible];
  const text = landingPageText(blocks);
  const html = renderLandingPageBlocksHtml(blocks, "https://example.com", "Page");
  for (const output of [text, html]) {
    assert.match(output, /Public copy/);
    assert.doesNotMatch(output, /Secret section|Hidden copy/);
  }
  const restored = { ...hidden, hidden: false };
  assert.match(landingPageText([restored]), /Hidden copy/);
  assert.match(renderLandingPageBlocksHtml([restored], "https://example.com", "Page"), /Hidden copy/);
});
