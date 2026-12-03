import { Router, type IRouter } from "express";
import { z } from "zod";
import { and, count, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import {
  db,
  assetsTable,
  mediaTable,
  assetCategoriesTable,
} from "@workspace/db";
import { requireAuth, requireRole } from "../../middlewares/auth";
import { selectLegacyAsset } from "../../lib/legacyAssetMedia";
import { audit } from "../../lib/audit";

const router: IRouter = Router();

const PAGE_SIZE_MAX = 100;

const ListQuery = z.object({
  search: z.string().trim().min(1).optional(),
  categoryId: z.string().uuid().optional(),
  source: z.enum(["asset", "media", "all"]).default("all"),
  kind: z.enum(["image", "document", "video"]).optional(),
  uncategorized: z.enum(["true", "false", "1", "0"]).optional().transform(v => v === "true" || v === "1"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(PAGE_SIZE_MAX).default(48),
});

/**
 * Unified list view that merges the legacy `assets` table and the `media`
 * table into a single response for the admin Asset Library page.
 *
 * Each row carries a `source` discriminator so the UI can route delete/update
 * operations back to the correct underlying endpoint.
 */
router.get("/cms/library/assets", requireAuth, async (req, res) => {
  const parsed = ListQuery.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid query" });
    return;
  }
  const { search, categoryId, source, kind, uncategorized, page, pageSize } = parsed.data;
  const offset = (page - 1) * pageSize;

  const assetConditions: SQL[] = [];
  // Once an older asset is selected it also has a media UUID. Show its
  // canonical media entry once, not two copies of the same stored file.
  if (source === "all") {
    assetConditions.push(sql`not exists (select 1 from ${mediaTable} where ${mediaTable.storageKey} = ${assetsTable.storageKey})`);
  }
  if (search) {
    const like = `%${search}%`;
    const assetSearch = or(
      ilike(assetsTable.originalName, like),
      ilike(assetsTable.filename, like),
      ilike(assetsTable.altText, like),
      sql`exists (select 1 from ${mediaTable} m, unnest(m.tags) as t(tag) where m.storage_key = ${assetsTable.storageKey} and t.tag ilike ${like})`,
    );
    if (assetSearch) assetConditions.push(assetSearch);
  }
  if (uncategorized) {
    assetConditions.push(isNull(assetsTable.categoryId));
  } else if (categoryId) {
    assetConditions.push(eq(assetsTable.categoryId, categoryId));
  }

  const mediaConditions: SQL[] = [];
  if (kind) {
    const pattern = kind === "image" ? "image/%" : kind === "video" ? "video/%" : null;
    if (pattern) {
      assetConditions.push(ilike(assetsTable.mimeType, pattern));
      mediaConditions.push(ilike(mediaTable.mime, pattern));
    } else {
      assetConditions.push(sql`${assetsTable.mimeType} not like 'image/%' and ${assetsTable.mimeType} not like 'video/%' and ${assetsTable.mimeType} not like 'audio/%'`);
      mediaConditions.push(sql`${mediaTable.mime} not like 'image/%' and ${mediaTable.mime} not like 'video/%' and ${mediaTable.mime} not like 'audio/%'`);
    }
  }
  if (search) {
    const like = `%${search}%`;
    const mediaSearch = or(
      ilike(mediaTable.altText, like),
      ilike(mediaTable.originalName, like),
      ilike(mediaTable.storageKey, like),
      sql`exists (select 1 from unnest(${mediaTable.tags}) as t(tag) where t.tag ilike ${like})`,
    );
    if (mediaSearch) mediaConditions.push(mediaSearch);
  }
  if (uncategorized) {
    mediaConditions.push(isNull(mediaTable.categoryId));
  } else if (categoryId) {
    mediaConditions.push(eq(mediaTable.categoryId, categoryId));
  }

  const assetWhere =
    assetConditions.length === 0
      ? undefined
      : assetConditions.length === 1
        ? assetConditions[0]
        : and(...assetConditions);
  const mediaWhere =
    mediaConditions.length === 0
      ? undefined
      : mediaConditions.length === 1
        ? mediaConditions[0]
        : and(...mediaConditions);

  const wantAssets = source === "all" || source === "asset";
  const wantMedia = source === "all" || source === "media";

  const [assetRows, mediaRows, assetTotal, mediaTotal, categories] = await Promise.all([
    wantAssets
      ? assetWhere
        ? db
            .select()
            .from(assetsTable)
            .where(assetWhere)
            .orderBy(desc(assetsTable.uploadedAt), desc(assetsTable.storageKey))
            .limit(pageSize)
            .offset(offset)
        : db
            .select()
            .from(assetsTable)
            .orderBy(desc(assetsTable.uploadedAt), desc(assetsTable.storageKey))
            .limit(pageSize)
            .offset(offset)
      : Promise.resolve([]),
    wantMedia
      ? mediaWhere
        ? db
            .select()
            .from(mediaTable)
            .where(mediaWhere)
            .orderBy(desc(mediaTable.createdAt), desc(mediaTable.storageKey))
            .limit(pageSize)
            .offset(offset)
        : db
            .select()
            .from(mediaTable)
            .orderBy(desc(mediaTable.createdAt), desc(mediaTable.storageKey))
            .limit(pageSize)
            .offset(offset)
      : Promise.resolve([]),
    wantAssets
      ? (assetWhere
          ? db.select({ n: count() }).from(assetsTable).where(assetWhere)
          : db.select({ n: count() }).from(assetsTable)
        ).then((r) => r[0]?.n ?? 0)
      : Promise.resolve(0),
    wantMedia
      ? (mediaWhere
          ? db.select({ n: count() }).from(mediaTable).where(mediaWhere)
          : db.select({ n: count() }).from(mediaTable)
        ).then((r) => r[0]?.n ?? 0)
      : Promise.resolve(0),
    db.select().from(assetCategoriesTable),
  ]);

  const categoryBySlug = new Map(categories.map((c) => [c.slug, c]));
  const categoryById = new Map(categories.map((c) => [c.id, c]));
  // The source-specific older-files view must expose tags saved on its linked
  // media record too (the all-files view already deduplicates to that record).
  const linkedMedia = assetRows.length
    ? await db.select().from(mediaTable).where(inArray(mediaTable.storageKey, assetRows.map(row => row.storageKey)))
    : [];
  const mediaByStorageKey = new Map(linkedMedia.map(row => [row.storageKey, row]));

  type UnifiedItem = {
    source: "asset" | "media";
    id: string;
    storageKey: string;
    publicUrl: string | null;
    mime: string | null;
    byteSize: number | null;
    width: number | null;
    height: number | null;
    altText: string | null;
    originalName: string | null;
    tags: string[];
    categoryId: string | null;
    categorySlug: string | null;
    categoryLabel: string | null;
    uploadedAt: string;
    replacedAt: string | null;
  };

  const items: UnifiedItem[] = [];

  for (const r of assetRows) {
    const cat =
      (r.categoryId && categoryById.get(r.categoryId)) ||
      (r.category && categoryBySlug.get(r.category)) ||
      null;
    items.push({
      source: "asset",
      id: String(r.id),
      storageKey: r.storageKey,
      publicUrl: null,
      mime: r.mimeType,
      byteSize: r.size,
      width: null,
      height: null,
      altText: r.altText,
      originalName: r.originalName,
      tags: mediaByStorageKey.get(r.storageKey)?.tags ?? [],
      categoryId: cat?.id ?? null,
      categorySlug: cat?.slug ?? r.category ?? null,
      categoryLabel: cat?.label ?? null,
      uploadedAt: r.uploadedAt.toISOString(),
      replacedAt: r.replacedAt?.toISOString() ?? null,
    });
  }

  for (const r of mediaRows) {
    const cat = r.categoryId ? categoryById.get(r.categoryId) : null;
    items.push({
      source: "media",
      id: r.id,
      storageKey: r.storageKey,
      publicUrl: r.publicUrl,
      mime: r.mime,
      byteSize: r.byteSize,
      width: r.width,
      height: r.height,
      altText: r.altText,
      originalName: r.originalName,
      tags: r.tags ?? [],
      categoryId: cat?.id ?? null,
      categorySlug: cat?.slug ?? null,
      categoryLabel: cat?.label ?? null,
      uploadedAt: r.createdAt.toISOString(),
      replacedAt: r.replacedAt?.toISOString() ?? null,
    });
  }

  items.sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt) || b.storageKey.localeCompare(a.storageKey));

  const total = Number(assetTotal) + Number(mediaTotal);
  res.json({ items, total, page, pageSize });
});

router.post("/cms/library-assets/asset/:id/media", requireAuth,
  requireRole("admin", "editor", "author", "contributor"), async (req, res) => {
    const parsed = z.coerce.number().int().min(1).max(2147483647).safeParse(req.params.id);
    if (!parsed.success) { res.status(400).json({ error: "Invalid asset identifier." }); return; }
    const row = await selectLegacyAsset(parsed.data, req.authedUser!.id);
    if (!row) { res.status(404).json({ error: "Asset not found." }); return; }
    await audit({ actorId: req.authedUser!.id, action: "asset.media.select", entity: "asset", entityId: String(parsed.data) });
    res.json(row);
  });

export default router;
