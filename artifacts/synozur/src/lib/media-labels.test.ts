import { test } from "node:test";
import assert from "node:assert/strict";
import { fileTypeLabel, isPlaceholderTitle, mediaDisplayName, parseTagInput } from "./media-labels";

const key = "/objects/uploads/0f8e3c2a-1b2c-4d5e-8f90-123456789abc";

test("placeholder titles are flagged", () => {
  assert.equal(isPlaceholderTitle({ altText: "Image: Slide3" }), true);
  assert.equal(isPlaceholderTitle({ altText: "AdobeStock_515434012" }), true);
  assert.equal(isPlaceholderTitle({ altText: "wix:https://static.wixstatic.com/media/b805ce_87ec~mv2.jpg" }), true);
  assert.equal(isPlaceholderTitle({ altText: "https://example.com/photo.jpg" }), true);
  assert.equal(isPlaceholderTitle({ altText: "IMG_2041" }), true);
  assert.equal(isPlaceholderTitle({ altText: "team-photo", originalName: "team-photo.jpg" }), true);
  assert.equal(isPlaceholderTitle({ altText: "" }), true);
  assert.equal(isPlaceholderTitle({ altText: "Minneapolis skyline at dusk", originalName: "AdobeStock_515434012.jpeg" }), false);
});

test("display names never fall back to the storage UUID", () => {
  assert.equal(mediaDisplayName({ storageKey: key, mime: "image/jpeg", altText: "Image: AdobeStock_1", originalName: "AdobeStock_1.jpeg" }), "AdobeStock_1");
  assert.equal(mediaDisplayName({ storageKey: key, mime: "image/jpeg", altText: "Minneapolis skyline" }), "Minneapolis skyline");
  assert.equal(mediaDisplayName({ storageKey: key, mime: "application/pdf", altText: "Image: x", originalName: "North Star.pdf" }), "North Star.pdf");
  assert.equal(mediaDisplayName({ storageKey: key, mime: "application/pdf", altText: "Image: 0f8e3c2a-1b2c-4d5e-8f90-123456789abc" }), "Untitled document");
});

test("file type labels and tag parsing", () => {
  assert.equal(fileTypeLabel({ mime: "application/pdf" }), "PDF");
  assert.equal(fileTypeLabel({ mime: null, originalName: "deck.pptx" }), "PPTX");
  assert.deepEqual(parseTagInput("Skyline, minneapolis,  ,skyline", ["Minneapolis"]), ["Minneapolis", "Skyline"]);
});
