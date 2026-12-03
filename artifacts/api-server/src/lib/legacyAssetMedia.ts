import { eq, inArray, sql } from "drizzle-orm";
import { assetCategoriesTable, assetsTable, db, mediaTable } from "@workspace/db";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Shared metadata is written atomically; tags live only on the media record. */
export async function syncLegacyMetadata(
  tx: Transaction,
  storageKeys: string[],
  updates: { altText?: string; categoryId?: string | null },
) {
  if (!storageKeys.length) return;
  const values: Partial<typeof assetsTable.$inferInsert> = {};
  if (updates.altText !== undefined) values.altText = updates.altText;
  if (updates.categoryId !== undefined) {
    const category = updates.categoryId
      ? await tx.query.assetCategoriesTable.findFirst({ where: eq(assetCategoriesTable.id, updates.categoryId) })
      : null;
    values.categoryId = updates.categoryId;
    values.category = category?.slug ?? null;
  }
  if (Object.keys(values).length) {
    await tx.update(assetsTable).set(values).where(inArray(assetsTable.storageKey, storageKeys));
  }
}

/** Reuse the bytes/URL; callers that store media UUIDs must not receive a serial asset ID. */
export async function selectLegacyAsset(id: number, uploadedBy: string) {
  return db.transaction(async (tx) => {
    const initial = await tx.query.assetsTable.findFirst({ where: eq(assetsTable.id, id) });
    if (!initial) return null;
    // Selection and file replacement share a lock so a new reference cannot
    // capture an outdated SharePoint overlay during an upload.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${initial.storageKey}, 0))`);
    const asset = await tx.query.assetsTable.findFirst({ where: eq(assetsTable.id, id) });
    if (!asset) return null;
    const existing = await tx.query.mediaTable.findFirst({ where: eq(mediaTable.storageKey, asset.storageKey) });
    if (existing) return existing;
    const category = !asset.categoryId && asset.category
      ? await tx.query.assetCategoriesTable.findFirst({ where: eq(assetCategoriesTable.slug, asset.category) })
      : null;
    const [created] = await tx.insert(mediaTable).values({
      storageKey: asset.storageKey,
      publicUrl: asset.storageKey.startsWith("/objects/") ? `/api/storage${asset.storageKey}` : asset.storageKey,
      mime: asset.mimeType,
      byteSize: asset.size,
      originalName: asset.originalName,
      altText: asset.altText?.trim() || asset.originalName || asset.filename,
      categoryId: asset.categoryId ?? category?.id ?? null,
      speFileId: asset.speFileId,
      speContainerId: asset.speContainerId,
      replacedAt: asset.replacedAt,
      createdAt: asset.uploadedAt,
      uploadedBy,
    }).onConflictDoNothing({ target: mediaTable.storageKey }).returning();
    return created ?? await tx.query.mediaTable.findFirst({ where: eq(mediaTable.storageKey, asset.storageKey) });
  });
}
