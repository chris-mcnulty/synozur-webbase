import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { stageAndPublishReplacement, validateAssetReplacement } from "./assetReplacement";
import { publicImageIdentity } from "./storage/publicImageCache";

const pdf = { mime: "application/pdf", originalName: "old.pdf" };
const pdfBytes = Buffer.from("%PDF-1.7\nnew file\n%%EOF");

test("PDF replacement preserves PDF type even when a browser reports octet-stream", async () => {
  assert.deepEqual(await validateAssetReplacement(pdf, "new.pdf", "application/octet-stream", pdfBytes),
    { mime: "application/pdf", width: null, height: null });
});

test("legacy PDF filenames require a PDF even if the stored MIME was generic", async () => {
  const old = { mime: "application/octet-stream", originalName: "old.pdf" };
  assert.equal((await validateAssetReplacement(old, "new.pdf", "application/pdf", pdfBytes)).mime, "application/pdf");
  await assert.rejects(validateAssetReplacement(old, "new.png", "image/png", pdfBytes), /PDF/);
});

test("PDF validation rejects renamed HTML, empty files, wrong types and invalid names", async () => {
  await assert.rejects(validateAssetReplacement(pdf, "new.pdf", "application/pdf", Buffer.from("<html>not a PDF</html>")), /PDF/);
  await assert.rejects(validateAssetReplacement(pdf, "new.pdf", "text/html", pdfBytes), /PDF/);
  await assert.rejects(validateAssetReplacement(pdf, "new.pdf", "application/pdf", Buffer.alloc(0)), /non-empty/);
  await assert.rejects(validateAssetReplacement(pdf, "../new.pdf", "application/pdf", pdfBytes), /filename/);
  await assert.rejects(validateAssetReplacement(pdf, "new\n.pdf", "application/pdf", pdfBytes), /filename/);
});

test("image replacement validates decoded bytes and updates dimensions", async () => {
  const bytes = await sharp({ create: { width: 24, height: 16, channels: 3, background: "#810ffb" } }).png().toBuffer();
  const old = { mime: "image/png", originalName: "old.png" };
  assert.deepEqual(await validateAssetReplacement(old, "new.png", "image/png", bytes),
    { mime: "image/png", width: 24, height: 16 });
  await assert.rejects(validateAssetReplacement(old, "new.png", "image/png", pdfBytes), /valid image/);
  await assert.rejects(validateAssetReplacement(old, "new.jpg", "image/jpeg", bytes), /same file type/);
});

test("replacement cannot introduce executable or active web content", async () => {
  for (const mime of ["text/html", "image/svg+xml", "application/javascript", "application/x-msdownload"]) {
    await assert.rejects(validateAssetReplacement({ mime, originalName: "old" }, "new", mime, Buffer.from("content")), /does not support/);
  }
});

test("document formats already offered by the library support same-type replacement", async () => {
  for (const mime of [
    "text/plain", "text/csv", "application/x-zip-compressed", "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-powerpoint", "application/vnd.ms-excel",
  ]) {
    assert.equal((await validateAssetReplacement({ mime, originalName: "old" }, "new", mime, Buffer.from("document"))).mime, mime);
  }
});

test("replacement rejects files above the upload size limit", async () => {
  await assert.rejects(validateAssetReplacement(pdf, "new.pdf", "application/pdf", Buffer.alloc(50 * 1024 * 1024 + 1)), /50 MB/);
});

test("failed upload never attempts to publish or discard the original", async () => {
  await assert.rejects(stageAndPublishReplacement({
    upload: async () => { throw new Error("upload failed"); },
    publish: async () => { assert.fail("must not publish"); },
    discard: async () => { assert.fail("must not delete any file"); },
  }), /upload failed/);
});

test("successful replacement publishes only after upload and keeps the new file", async () => {
  const calls: string[] = [];
  const result = await stageAndPublishReplacement({
    upload: async () => { calls.push("upload"); return "new-file"; },
    publish: async (file) => { calls.push(`publish:${file}`); return true; },
    discard: async () => { assert.fail("must keep successful file"); },
  });
  assert.deepEqual(calls, ["upload", "publish:new-file"]);
  assert.deepEqual(result, { file: "new-file", committed: true });
});

test("database failure discards only the new upload", async () => {
  const removed: string[] = [];
  await assert.rejects(stageAndPublishReplacement({
    upload: async () => "new-file",
    publish: async () => { throw new Error("database failed"); },
    discard: async (file) => { removed.push(file); },
  }), /database failed/);
  assert.deepEqual(removed, ["new-file"]);
});

test("a concurrent replacement conflict discards the losing upload", async () => {
  const removed: string[] = [];
  const result = await stageAndPublishReplacement({
    upload: async () => "losing-file",
    publish: async () => false,
    discard: async (file) => { removed.push(file); },
  });
  assert.equal(result.committed, false);
  assert.deepEqual(removed, ["losing-file"]);
});

test("image cache identity changes even when URL, MIME and size stay the same", () => {
  const original = { storageKey: "/objects/existing", speFileId: "old", speContainerId: "container", mime: "image/png", byteSize: 100 };
  assert.notEqual(publicImageIdentity(original), publicImageIdentity({ ...original, speFileId: "new" }));
});
