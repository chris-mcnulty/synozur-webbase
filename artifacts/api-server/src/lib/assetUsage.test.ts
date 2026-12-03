import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mock, test } from "node:test";
import * as database from "@workspace/db";

assert.notEqual(process.env.NODE_ENV, "production", "Development fixtures only");
let fixtureDb = database.db;
await mock.module("@workspace/db", {
  namedExports: {
    ...database,
    db: new Proxy(database.db, {
      get(_target, key) {
        const value = Reflect.get(fixtureDb, key);
        return typeof value === "function" ? value.bind(fixtureDb) : value;
      },
    }),
  },
});
const { findAssetUsage, usageFields } = await import("./assetUsage");

test("matches exact legacy IDs, media IDs, HTML/Markdown and nested block URLs", () => {
  const id = randomUUID();
  const identity = {
    assetIds: ["12"], mediaIds: [id],
    urls: ["/objects/uploads/example.png", "/api/storage/objects/uploads/example.png"],
    origins: ["https://www.synozur.com"],
  };
  assert.deepEqual(usageFields({
    imageAssetId: 12, documentAssetId: "12", heroImageId: id,
    bodyHtml: '<img src="https://www.synozur.com/api/storage/objects/uploads/example.png?w=1200&amp;fmt=jpeg">',
    blocks: [{ image: { url: "/api/storage/objects/uploads/example.png" } }],
    bodyMarkdown: "[Download](/api/storage/objects/uploads/example.png)",
    unrelatedNumber: 12, title: "There are 12 examples",
    otherFile: "/api/storage/objects/uploads/example.png-extra",
    otherHost: "https://other.example/api/storage/objects/uploads/example.png",
  }, identity), ["imageAssetId", "documentAssetId", "heroImageId", "bodyHtml", "blocks", "bodyMarkdown"]);
  assert.deepEqual(usageFields({ imageAssetId: 12, imageMediaId: randomUUID() }, identity), []);
  assert.deepEqual(usageFields({ imageAssetId: 12, imageMediaId: id }, identity), ["imageMediaId"]);
});

test("usage query includes both identities, groups fields, resolves resource parents and never mutates content", async () => {
  const rollback = new Error("Rollback disposable usage fixtures");
  try {
    await database.db.transaction(async (tx) => {
      fixtureDb = tx as unknown as typeof database.db;
      const tag = randomUUID();
      const storageKey = `/objects/uploads/usage-${tag}.png`;
      const publicUrl = `/api/storage${storageKey}`;
      const [asset] = await tx.insert(database.assetsTable).values({
        filename: "usage.png", originalName: "usage.png", mimeType: "image/png",
        size: 123, storageKey,
      }).returning();
      const [media] = await tx.insert(database.mediaTable).values({
        storageKey, publicUrl, mime: "image/png", altText: "Usage fixture",
      }).returning();
      const [event] = await tx.insert(database.eventsTable).values({
        title: "Legacy fixture", slug: `usage-${tag}`, startDate: new Date(),
        imageAssetId: asset!.id,
      }).returning();
      const [page] = await tx.insert(database.landingPagesTable).values({
        title: "Draft usage fixture", slug: `usage-${tag}`,
        heroImage: publicUrl,
        blocks: [{ type: "image", image: { url: `${publicUrl}?w=900` } }],
        status: "draft",
      }).returning();
      const [deleted] = await tx.insert(database.landingPagesTable).values({
        title: "Deleted usage fixture", slug: `deleted-usage-${tag}`,
        heroImage: publicUrl, deletedAt: new Date(),
      }).returning();
      const [collateral] = await tx.insert(database.collateralTable).values({
        title: "Resource parent fixture", slug: `usage-${tag}`, type: "video",
      }).returning();
      const [resource] = await tx.insert(database.collateralResourcesTable).values({
        collateralId: collateral!.id, mediaId: media!.id, label: "Companion fixture",
      }).returning();
      const [unreferenced] = await tx.insert(database.mediaTable).values({
        storageKey: `/objects/uploads/unused-${tag}.png`,
        publicUrl: `/api/storage/objects/uploads/unused-${tag}.png`,
        altText: "Unused fixture",
      }).returning();
      for (const source of ["asset", "media"] as const) {
        const usage = await findAssetUsage(source, source === "asset" ? String(asset!.id) : media!.id, "https://www.synozur.com");
        assert.ok(usage);
        assert.equal(usage.total, 3);
        assert.ok(usage.items.some((item) => item.kind === "Event" && item.id === String(event!.id)));
        const pageUsage = usage.items.find((item) => item.id === page!.id)!;
        assert.deepEqual(pageUsage.fields.sort(), ["blocks", "heroImage"]);
        assert.equal(pageUsage.status, "draft");
        assert.equal(usage.items.some((item) => item.id === deleted!.id), false);
        const resourceUsage = usage.items.find((item) => item.id === resource!.id)!;
        assert.equal(resourceUsage.path, `/library/${collateral!.slug}`);
        assert.ok(resourceUsage.title.includes(collateral!.title));
        if (source === "asset") assert.ok(usage.warnings.some((warning) => warning.includes("updates both file references together")));
      }
      assert.equal((await findAssetUsage("media", unreferenced!.id, "https://www.synozur.com"))!.total, 0);
      assert.equal(await findAssetUsage("media", randomUUID(), "https://www.synozur.com"), null);
      const [unchanged] = await tx.select().from(database.assetsTable)
        .where((await import("drizzle-orm")).eq(database.assetsTable.id, asset!.id));
      assert.deepEqual(unchanged, asset);
      throw rollback;
    });
  } catch (err) {
    if (err !== rollback) throw err;
  } finally {
    fixtureDb = database.db;
    await database.pool.end();
  }
});
