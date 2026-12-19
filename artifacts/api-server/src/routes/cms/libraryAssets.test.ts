import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { mock, test } from "node:test";
import express from "express";
import { eq, inArray } from "drizzle-orm";
import { db, pool, assetsTable, mediaTable, usersTable, auditLogTable, assetCategoriesTable, rolesTable, userRoles } from "@workspace/db";
import type { AuthedUser } from "../../middlewares/auth";
import router from "./libraryAssets";
import mediaRouter from "./media";
import assetsRouter from "../assets";
import replacementRouter from "../assetReplacement";
import { SpeAssetStorageBackend } from "../../lib/storage/speBackend";
import { ListLibraryAssetsResponse, SelectLegacyLibraryAssetResponse } from "@workspace/api-zod";

test("older images remain searchable, selectable as real UUIDs, and deduplicated without changing files", async () => {
  assert.notEqual(process.env.NODE_ENV, "production", "This integration test is development-only.");
  const token = randomUUID();
  const actorId = randomUUID();
  const assetIds: number[] = [];
  const keys: string[] = [];
  await db.insert(usersTable).values({ id: actorId, displayName: "Disposable picker test" });
  const [category] = await db.insert(assetCategoriesTable).values({ label: `Picker ${token}`, slug: `picker-${token}` }).returning();
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const role = req.get("x-test-role");
    if (role) req.authedUser = { id: actorId, roles: [role], authProvider: "native" } as AuthedUser;
    req.log = { error() {}, warn() {} } as unknown as typeof req.log;
    next();
  });
  app.use("/api", router);
  app.use("/api", mediaRouter);
  app.use("/api", assetsRouter);
  app.use("/api", replacementRouter);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  const select = (id: number, role?: string) => fetch(`${base}/cms/library-assets/asset/${id}/media`, {
    method: "POST", headers: role ? { "x-test-role": role } : {},
  });
  const list = async (params = "") => {
    const response = await fetch(`${base}/cms/library/assets?search=${token}&${params}`, { headers: { "x-test-role": "editor" } });
    assert.equal(response.status, 200);
    return ListLibraryAssetsResponse.parse(await response.json());
  };
  try {
    for (const [index, mime] of ["image/jpeg", "image/jpeg", "application/pdf"].entries()) {
      const storageKey = `/objects/picker-test-${token}-${index}`;
      keys.push(storageKey);
      const [asset] = await db.insert(assetsTable).values({
        filename: `${token}-${index}`, originalName: `AdobeStock_${token}-${index}.${index === 2 ? "pdf" : "jpeg"}`,
        altText: `New York City Empire State ${token} ${index}`, mimeType: mime, size: 321,
        categoryId: category.id, storageKey,
        speFileId: `unchanged-test-file-${index}`, speContainerId: "unchanged-test-container",
        uploadedAt: new Date(Date.UTC(2026, 0, 1, 0, index)),
      }).returning();
      assetIds.push(asset.id);
    }
    const images = await list("kind=image");
    assert.equal(images.total, 2);
    assert.ok(images.items.every((item: { source: string }) => item.source === "asset"));
    assert.equal((await list("kind=document")).total, 1);
    const page1 = await list("kind=image&pageSize=1&page=1");
    const page2 = await list("kind=image&pageSize=1&page=2");
    assert.notEqual(page1.items[0].id, page2.items[0].id);
    assert.equal((await list(`kind=image&categoryId=${category.id}&uncategorized=false`)).total, 2);
    assert.equal((await select(assetIds[0]!)).status, 401);
    assert.equal((await select(assetIds[0]!, "reader")).status, 403);
    assert.equal((await select(0, "editor")).status, 400);
    const responses = await Promise.all([select(assetIds[0]!, "editor"), select(assetIds[0]!, "editor")]);
    assert.ok(responses.every(response => response.status === 200));
    const [first, repeated] = await Promise.all(responses.map(async response => SelectLegacyLibraryAssetResponse.parse(await response.json())));
    assert.ok(first && repeated);
    assert.match(first.id, /^[0-9a-f-]{36}$/);
    assert.equal(first.id, repeated.id);
    assert.equal(first.storageKey, keys[0]);
    assert.equal(first.publicUrl, `/api/storage${keys[0]}`);
    assert.match(first.altText, /^New York City Empire State/);
    assert.equal(first.categoryId, category.id);
    const [persisted] = await db.select().from(mediaTable).where(eq(mediaTable.id, first.id));
    assert.equal(persisted?.speFileId, "unchanged-test-file-0");
    assert.equal(persisted?.speContainerId, "unchanged-test-container");
    assert.equal(persisted?.originalName, `AdobeStock_${token}-0.jpeg`);
    const after = await list("kind=image");
    assert.equal(after.total, 2);
    assert.equal(after.items.filter((item: { storageKey: string }) => item.storageKey === keys[0]).length, 1);
    assert.equal(after.items.find((item: { storageKey: string }) => item.storageKey === keys[0])?.source, "media");
    assert.equal((await list("kind=image&source=asset")).total, 2);
    const original = await db.query.assetsTable.findFirst({ where: eq(assetsTable.id, assetIds[0]!) });
    assert.equal(original?.speFileId, persisted?.speFileId);

    const metadataRequest = (path: string, body: unknown, role: string | null = "editor", method = "PATCH") =>
      fetch(`${base}${path}`, {
        method,
        headers: { "content-type": "application/json", ...(role ? { "x-test-role": role } : {}) },
        body: JSON.stringify(body),
      });
    const mediaPath = `/cms/media/${first.id}`;
    assert.equal((await metadataRequest(mediaPath, { tags: ["blocked"] }, null)).status, 401);
    assert.equal((await metadataRequest(mediaPath, { tags: ["blocked"] }, "reader")).status, 403);
    assert.equal((await metadataRequest(mediaPath, { tags: ["x".repeat(61)] })).status, 400);
    assert.equal((await metadataRequest(mediaPath, { categoryId: randomUUID() })).status, 400);
    const renamed = `Empire State tagged ${token}`;
    const updated = await metadataRequest(mediaPath, {
      altText: renamed, tags: [" Sky  line ", "sky line", "New York"], categoryId: null,
    });
    assert.equal(updated.status, 200);
    const metadata = SelectLegacyLibraryAssetResponse.parse(await updated.json());
    assert.deepEqual(metadata.tags, ["Sky line", "New York"]);
    assert.equal(metadata.altText, renamed);
    assert.equal(metadata.categoryId, null);
    const legacyAfterEdit = await db.query.assetsTable.findFirst({ where: eq(assetsTable.id, assetIds[0]!) });
    assert.equal(legacyAfterEdit?.altText, renamed);
    assert.equal(legacyAfterEdit?.categoryId, null);
    assert.equal(legacyAfterEdit?.category, null);
    const tagged = await fetch(`${base}/cms/library/assets?search=Sky%20line&source=asset`, {
      headers: { "x-test-role": "editor" },
    });
    const taggedList = ListLibraryAssetsResponse.parse(await tagged.json());
    assert.ok(taggedList.items.some(item => item.id === String(assetIds[0]) && item.tags?.includes("Sky line")));
    assert.equal((await list("kind=image&uncategorized=true")).items.some(item => item.id === first.id), true);

    // Bulk assignment accepts the resolved UUID alongside a native media UUID.
    // Concurrent resolution still returns the same one-to-one reference.
    const second = SelectLegacyLibraryAssetResponse.parse(await (await select(assetIds[1]!, "editor")).json());
    const nativeKey = `/objects/picker-native-${token}`;
    keys.push(nativeKey);
    const [native] = await db.insert(mediaTable).values({
      storageKey: nativeKey, publicUrl: `/api/storage${nativeKey}`, altText: `Native ${token}`, uploadedBy: actorId,
    }).returning();
    const bulkPath = "/cms/media/bulk-category";
    assert.equal((await metadataRequest(bulkPath, { ids: [String(assetIds[1])], categoryId: category.id }, "editor", "POST")).status, 400);
    assert.equal((await metadataRequest(bulkPath, { ids: [second.id], categoryId: category.id }, "reader", "POST")).status, 403);
    for (const categoryId of [category.id, null]) {
      const bulk = await metadataRequest(bulkPath, { ids: [first.id, second.id, native.id], categoryId }, "editor", "POST");
      assert.equal(bulk.status, 200);
      assert.deepEqual(await bulk.json(), { updated: 3 });
      for (const id of assetIds.slice(0, 2)) {
        const row = await db.query.assetsTable.findFirst({ where: eq(assetsTable.id, id) });
        assert.equal(row?.categoryId, categoryId);
        assert.equal(row?.category, categoryId ? category.slug : null);
      }
      const row = await db.query.mediaTable.findFirst({ where: eq(mediaTable.id, native.id) });
      assert.equal(row?.categoryId, categoryId);
    }
    // Editing from the older asset endpoint cannot leave the linked title or
    // category stale, nor overwrite the media-only tags.
    const adminRole = await db.query.rolesTable.findFirst({ where: eq(rolesTable.name, "admin") });
    assert.ok(adminRole, "The development database must have its seeded admin role");
    await db.insert(userRoles).values({ userId: actorId, roleId: adminRole.id });
    assert.equal((await metadataRequest(`/assets/${assetIds[0]}`, { altText: renamed, categoryId: category.id }, "admin")).status, 200);
    const finalMedia = await db.query.mediaTable.findFirst({ where: eq(mediaTable.id, first.id) });
    assert.equal(finalMedia?.categoryId, category.id);
    assert.deepEqual(finalMedia?.tags, ["Sky line", "New York"]);
    for (const field of ["storageKey", "speFileId", "speContainerId", "originalName", "replacedAt", "size", "mimeType", "uploadedAt"] as const) {
      assert.deepEqual(legacyAfterEdit?.[field], original?.[field], `legacy ${field} must be preserved`);
    }
    for (const field of ["storageKey", "publicUrl", "speFileId", "speContainerId", "originalName", "replacedAt", "byteSize", "mime", "createdAt"] as const) {
      assert.deepEqual(finalMedia?.[field], persisted?.[field], `media ${field} must be preserved`);
    }
    assert.equal((await metadataRequest(mediaPath, { tags: [] })).status, 200);
    assert.equal((await select(assetIds[0]!, "editor")).status, 200);
    assert.deepEqual((await db.query.mediaTable.findFirst({ where: eq(mediaTable.id, first.id) }))?.tags, []);

    // Exercise both replacement entry points with an isolated storage stub.
    // No cloud file is uploaded, overwritten or deleted by this test.
    const pdf = SelectLegacyLibraryAssetResponse.parse(await (await select(assetIds[2]!, "editor")).json());
    let uploadCount = 0;
    let release: (() => void) | undefined;
    let gate: Promise<void> | undefined;
    let arrivals = 0;
    const upload = mock.method(SpeAssetStorageBackend.prototype, "uploadObject", async () => {
      const n = ++uploadCount;
      if (gate) { arrivals++; if (arrivals === 2) release?.(); await gate; }
      return { storageKey: `/objects/test-replacement-${n}`, speFileId: `new-file-${n}`, speContainerId: "test-container" };
    });
    const discard = mock.method(SpeAssetStorageBackend.prototype, "deleteObject", async () => {});
    const replace = (source: string, id: string | number) => fetch(`${base}/cms/library-assets/${source}/${id}/file`, {
      method: "PUT",
      headers: { "x-test-role": "editor", "content-type": "application/octet-stream", "x-file-name": "revised.pdf", "x-file-type": "application/pdf" },
      body: Buffer.from("%PDF-1.7\nreplacement fixture\n%%EOF"),
    });
    try {
      assert.equal((await replace("asset", assetIds[2]!)).status, 204);
      assert.equal((await replace("media", pdf.id)).status, 204);
      gate = new Promise<void>(resolve => { release = resolve; });
      const conflicting = await Promise.all([replace("asset", assetIds[2]!), replace("media", pdf.id)]);
      assert.deepEqual(conflicting.map(response => response.status).sort(), [204, 409]);
      assert.equal(discard.mock.callCount(), 1);
      const legacy = await db.query.assetsTable.findFirst({ where: eq(assetsTable.id, assetIds[2]!) });
      const current = await db.query.mediaTable.findFirst({ where: eq(mediaTable.id, pdf.id) });
      assert.equal(legacy?.speFileId, current?.speFileId);
      assert.equal(legacy?.originalName, "revised.pdf");
      assert.equal(current?.storageKey, keys[2]);
      assert.equal(current?.publicUrl, `/api/storage${keys[2]}`);
    } finally {
      release?.();
      upload.mock.restore();
      discard.mock.restore();
    }
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
    if (keys.length) await db.delete(mediaTable).where(inArray(mediaTable.storageKey, keys));
    if (assetIds.length) {
      await db.delete(auditLogTable).where(eq(auditLogTable.actorId, actorId));
      await db.delete(assetsTable).where(inArray(assetsTable.id, assetIds));
    }
    await db.delete(assetCategoriesTable).where(eq(assetCategoriesTable.id, category.id));
    await db.delete(usersTable).where(eq(usersTable.id, actorId));
    await pool.end();
  }
});
