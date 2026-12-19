import { test } from "node:test";
import assert from "node:assert/strict";
import { chooseDocumentName, fileNameFromTitle, isIdLikeName } from "./mediaDocumentNames";

const PDF = "application/pdf";
test("id-like names are rejected", () => {
  assert.equal(isIdLikeName("0f8e3c2a-1b2c-4d5e-8f90-123456789abc"), true);
  assert.equal(isIdLikeName("0f8e3c2a-1b2c-4d5e-8f90-123456789abc.pdf"), true);
  assert.equal(isIdLikeName("01ABCDEFGHIJKLMNOPQRSTUVWXYZ"), true);
  assert.equal(isIdLikeName("North Star Method Overview.pdf"), false);
});
test("titles get an extension from the MIME type", () => {
  assert.equal(fileNameFromTitle("Copilot Readiness: A Guide", PDF), "Copilot Readiness A Guide.pdf");
  assert.equal(fileNameFromTitle("Already.pdf", PDF), "Already.pdf");
  assert.equal(fileNameFromTitle("Clip", "video/mp4"), "Clip.mp4");
  assert.equal(fileNameFromTitle("Unknown", null), "Unknown");
});
test("source priority: white paper, collateral, legacy asset, SPE, alt text", () => {
  const all = {
    whitePaperTitle: "WP", collateralTitle: "Coll", collateralLabel: "Download PDF",
    legacyAssetName: "legacy.pdf", speItemName: "spe.pdf", altText: "Image: Alt",
  };
  assert.equal(chooseDocumentName(all, PDF), "WP.pdf");
  assert.equal(chooseDocumentName({ ...all, whitePaperTitle: null }, PDF), "Coll.pdf");
  assert.equal(chooseDocumentName({ collateralTitle: "Coll", collateralLabel: "Slides" }, PDF), "Coll - Slides.pdf");
  assert.equal(chooseDocumentName({ legacyAssetName: "legacy.pdf", speItemName: "spe.pdf" }, PDF), "legacy.pdf");
  assert.equal(chooseDocumentName({ legacyAssetName: "0f8e3c2a-1b2c-4d5e-8f90-123456789abc", speItemName: "spe.pdf" }, PDF), "spe.pdf");
  assert.equal(chooseDocumentName({ altText: "Image: Brochure" }, PDF), "Brochure.pdf");
});
test("nothing usable returns null", () => {
  assert.equal(chooseDocumentName({ altText: "Image: 0f8e3c2a-1b2c-4d5e-8f90-123456789abc" }, PDF), null);
  assert.equal(chooseDocumentName({ altText: "Image: untitled" }, PDF), null);
  assert.equal(chooseDocumentName({}, PDF), null);
});
