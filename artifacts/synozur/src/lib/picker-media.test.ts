import assert from "node:assert/strict";
import { test } from "node:test";
import { toPickerMedia } from "./picker-media";

test("older New York images retain their title and stable URL with an unambiguous picker identity", () => {
  const result = toPickerMedia({
    source: "asset", id: "30", storageKey: "/objects/uploads/old-image",
    altText: "New York City", originalName: "AdobeStock.jpeg", mime: "image/jpeg",
    uploadedAt: "2026-01-01T00:00:00Z",
  });
  assert.equal(result.altText, "New York City");
  assert.equal(result.id, "asset:30");
  assert.equal(result.libraryId, "30");
  assert.equal(result.librarySource, "asset");
  assert.equal(result.publicUrl, "/api/storage/objects/uploads/old-image");
});

test("newer media keeps its real UUID, tags and public URL", () => {
  const result = toPickerMedia({
    source: "media", id: "media-uuid", storageKey: "/objects/uploads/current",
    publicUrl: "/api/storage/objects/uploads/current", tags: ["NYC"], altText: "Empire State Building",
    uploadedAt: "2026-01-01T00:00:00Z",
  });
  assert.equal(result.id, "media-uuid");
  assert.deepEqual(result.tags, ["NYC"]);
  assert.equal(result.publicUrl, "/api/storage/objects/uploads/current");
});
