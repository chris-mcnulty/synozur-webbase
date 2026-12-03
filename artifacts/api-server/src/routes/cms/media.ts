import { Router, type IRouter } from "express";
import { z } from "zod";
import { and, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { db, mediaTable, assetsTable, assetCategoriesTable } from "@workspace/db";
import { requireAuth, requireRole } from "../../middlewares/auth";
import { ObjectStorageService } from "../../lib/objectStorage";
import { audit } from "../../lib/audit";
import { syncLegacyMetadata } from "../../lib/legacyAssetMedia";
import { consumeSpeUpload } from "../../lib/storage/spe/uploadCache";
import { activeVisionProvider, PROVIDER_LABELS } from "../../lib/imageVision";
import {
  backfillOne,
  isImageMedia,
  listPlaceholderImageIds,
  mapWithConcurrency,
  suggestForMedia,
  suggestOnUpload,
} from "../../lib/mediaAiSuggest";

const router: IRouter = Router();
const objectStorageService = new ObjectStorageService();

const TagsField = z
  .array(z.string().trim().min(1).max(60))
  .max(30)
  .transform(normalizeTags);

/** Trim, collapse whitespace and de-duplicate case-insensitively, keeping
 *  the first spelling an editor used. */
export function normalizeTags(tags: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const tag = raw.replace(/\s+/g, " ").trim();
    const key = tag.toLowerCase();
    if (!tag || seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  return out;
}

const ListQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(500).default(50),
  search: z.string().trim().min(1).optional(),
  categoryId: z.string().uuid().optional(),
  uncategorized: z
    .string()
    .optional()
    .transform((v) => v === "true" || v === "1"),
});

router.get("/cms/media", requireAuth, async (req, res) => {
  const parsed = ListQuery.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid query" });
    return;
  }
  const { page, pageSize, search, categoryId, uncategorized } = parsed.data;
  const offset = (page - 1) * pageSize;

  const conditions: SQL[] = [];
  if (search) {
    const like = `%${search}%`;
    const searchExpr = or(
      ilike(mediaTable.altText, like),
      ilike(mediaTable.originalName, like),
      ilike(mediaTable.storageKey, like),
      // Partial, case-insensitive match against any tag.
      sql`exists (select 1 from unnest(${mediaTable.tags}) as t(tag) where t.tag ilike ${like})`,
    );
    if (searchExpr) conditions.push(searchExpr);
  }
  if (uncategorized) {
    conditions.push(isNull(mediaTable.categoryId));
  } else if (categoryId) {
    conditions.push(eq(mediaTable.categoryId, categoryId));
  }
  const where =
    conditions.length === 0
      ? undefined
      : conditions.length === 1
        ? conditions[0]
        : and(...conditions);

  const listQuery = where
    ? db.select().from(mediaTable).where(where)
    : db.select().from(mediaTable);
  const countQuery = where
    ? db.select({ c: sql<number>`count(*)::int` }).from(mediaTable).where(where)
    : db.select({ c: sql<number>`count(*)::int` }).from(mediaTable);

  const [items, totalRow] = await Promise.all([
    listQuery.orderBy(desc(mediaTable.createdAt)).limit(pageSize).offset(offset),
    countQuery,
  ]);
  res.json({ items, page, pageSize, total: totalRow[0]?.c ?? 0 });
});

// #142 Phase A — `altText` is required and non-empty. The `media` table
// enforces NOT NULL at the DB; the upload UI pre-fills from the file's
// `originalName` and surfaces a "needs review" badge for placeholder
// values so editors are prompted to write real copy.
const RegisterBody = z.object({
  storageKey: z.string().min(1),
  publicUrl: z.string().min(1),
  mime: z.string().nullish(),
  width: z.number().int().nullish(),
  height: z.number().int().nullish(),
  byteSize: z.number().int().nullish(),
  altText: z.string().trim().min(1, "Alt text is required"),
  originalName: z.string().nullish(),
  categoryId: z.string().uuid().nullish(),
  tags: TagsField.optional(),
});

router.post(
  "/cms/media",
  requireAuth,
  requireRole("admin", "editor", "author", "contributor"),
  async (req, res) => {
    const parsed = RegisterBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
      return;
    }
    if (parsed.data.categoryId) {
      const cat = await db.query.assetCategoriesTable.findFirst({
        where: eq(assetCategoriesTable.id, parsed.data.categoryId),
      });
      if (!cat) {
        res.status(400).json({ error: "Unknown categoryId" });
        return;
      }
    }
    const lastSegment =
      parsed.data.storageKey.split("/").filter(Boolean).pop() ?? "";
    const speEntry = lastSegment ? consumeSpeUpload(lastSegment) : null;

    const [row] = await db
      .insert(mediaTable)
      .values({
        storageKey: parsed.data.storageKey,
        publicUrl: parsed.data.publicUrl,
        mime: parsed.data.mime ?? speEntry?.contentType ?? null,
        width: parsed.data.width ?? null,
        height: parsed.data.height ?? null,
        byteSize: parsed.data.byteSize ?? speEntry?.size ?? null,
        altText: parsed.data.altText,
        originalName: parsed.data.originalName ?? speEntry?.originalName ?? null,
        categoryId: parsed.data.categoryId ?? null,
        tags: parsed.data.tags ?? [],
        uploadedBy: req.authedUser!.id,
        speFileId: speEntry?.speFileId ?? null,
        speContainerId: speEntry?.speContainerId ?? null,
      })
      .returning();
    res.status(201).json(row);
    // Replace the "Image: <file name>" placeholder with an AI title/tags in
    // the background; skipped if the editor renames it first.
    suggestOnUpload(row, { log: req.log });
  },
);

const UpdateBody = z.object({
  altText: z.string().trim().min(1).optional(),
  mime: z.string().nullish(),
  width: z.number().int().nullish(),
  height: z.number().int().nullish(),
  originalName: z.string().nullish(),
  categoryId: z.string().uuid().nullish(),
  tags: TagsField.optional(),
});

router.patch(
  "/cms/media/:id",
  requireAuth,
  requireRole("admin", "editor", "author", "contributor"),
  async (req, res) => {
    const parsed = UpdateBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
      return;
    }
    if (parsed.data.categoryId) {
      const cat = await db.query.assetCategoriesTable.findFirst({
        where: eq(assetCategoriesTable.id, parsed.data.categoryId),
      });
      if (!cat) {
        res.status(400).json({ error: "Unknown categoryId" });
        return;
      }
    }
    const updates: Partial<typeof mediaTable.$inferInsert> = {};
    if (parsed.data.altText !== undefined) updates.altText = parsed.data.altText;
    if (parsed.data.mime !== undefined) updates.mime = parsed.data.mime ?? null;
    if (parsed.data.width !== undefined) updates.width = parsed.data.width ?? null;
    if (parsed.data.height !== undefined) updates.height = parsed.data.height ?? null;
    if (parsed.data.originalName !== undefined)
      updates.originalName = parsed.data.originalName ?? null;
    if (parsed.data.categoryId !== undefined)
      updates.categoryId = parsed.data.categoryId ?? null;
    if (parsed.data.tags !== undefined) updates.tags = parsed.data.tags;
    if (Object.keys(updates).length === 0) {
      const existing = await db.query.mediaTable.findFirst({
        where: eq(mediaTable.id, String(req.params.id)),
      });
      if (!existing) {
        res.status(404).json({ error: "Not found" });
        return;
      }
      res.json(existing);
      return;
    }
    const row = await db.transaction(async (tx) => {
      const [updated] = await tx.update(mediaTable).set(updates)
        .where(eq(mediaTable.id, String(req.params.id))).returning();
      if (updated) await syncLegacyMetadata(tx, [updated.storageKey], parsed.data);
      return updated;
    });
    if (!row) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    await audit({
      actorId: req.authedUser!.id,
      action: "media.update",
      entity: "media",
      entityId: row.id,
    });
    res.json(row);
  },
);

// ---------------------------------------------------------------------------
// AI-suggested titles & tags. Microsoft Foundry when configured; otherwise
// the owner-approved Replit Anthropic integration. The provider in use is
// returned by /status and shown in the UI. With neither configured these
// endpoints report 503 and the UI disables the action.
// ---------------------------------------------------------------------------

function visionStatus() {
  const provider = activeVisionProvider();
  return provider
    ? { configured: true, provider: PROVIDER_LABELS[provider], message: null as string | null }
    : {
        configured: false,
        provider: PROVIDER_LABELS.foundry,
        message: "AI suggestions need Microsoft Foundry to be configured.",
      };
}

router.get("/cms/media/ai-suggest/status", requireAuth, (_req, res) => {
  res.json(visionStatus());
});

router.post(
  "/cms/media/:id/suggest",
  requireAuth,
  requireRole("admin", "editor", "author", "contributor"),
  async (req, res) => {
    const status = visionStatus();
    if (!status.configured) {
      res.status(503).json({ error: status.message });
      return;
    }
    const row = await db.query.mediaTable.findFirst({
      where: eq(mediaTable.id, String(req.params.id)),
    });
    if (!row) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    if (!isImageMedia(row)) {
      res.status(422).json({ error: "AI suggestions are only available for raster images." });
      return;
    }
    try {
      const suggestion = await suggestForMedia(row);
      res.json(suggestion);
    } catch (err) {
      req.log.warn({ err, mediaId: row.id }, "AI title/tag suggestion failed");
      res.status(502).json({
        error: `Could not get a suggestion: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  },
);

router.get(
  "/cms/media/ai-suggest/candidates",
  requireAuth,
  requireRole("admin"),
  async (_req, res) => {
    const ids = await listPlaceholderImageIds();
    res.json({ ids, total: ids.length });
  },
);

const BulkSuggestBody = z.object({
  ids: z.array(z.string().uuid()).min(1).max(25),
});

const BULK_SUGGEST_CONCURRENCY = 3;

router.post(
  "/cms/media/ai-suggest/bulk",
  requireAuth,
  requireRole("admin"),
  async (req, res) => {
    const status = visionStatus();
    if (!status.configured) {
      res.status(503).json({ error: status.message });
      return;
    }
    const parsed = BulkSuggestBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
      return;
    }
    const ids = [...new Set(parsed.data.ids)];
    const results = await mapWithConcurrency(ids, BULK_SUGGEST_CONCURRENCY, (id) =>
      backfillOne(id),
    );
    const count = (o: string) => results.filter((r) => r.outcome === o).length;
    const summary = {
      updated: count("updated"),
      skipped: count("skipped"),
      failed: count("failed"),
      results,
    };
    if (summary.updated > 0) {
      await audit({
        actorId: req.authedUser!.id,
        action: "media.ai_suggest_bulk",
        entity: "media",
        entityId: ids[0] ?? "",
        diff: {
          updated: results.filter((r) => r.outcome === "updated").map((r) => r.id),
          skipped: summary.skipped,
          failed: summary.failed,
        },
      });
    }
    res.json(summary);
  },
);

const BulkSetCategoryBody = z.object({
  ids: z.array(z.string().uuid()).min(1).max(500),
  categoryId: z.string().uuid().nullish(),
});

router.post(
  "/cms/media/bulk-category",
  requireAuth,
  requireRole("admin", "editor", "author", "contributor"),
  async (req, res) => {
    const parsed = BulkSetCategoryBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid body", details: parsed.error.flatten() });
      return;
    }
    const { ids, categoryId } = parsed.data;

    if (categoryId) {
      const cat = await db.query.assetCategoriesTable.findFirst({
        where: eq(assetCategoriesTable.id, categoryId),
      });
      if (!cat) {
        res.status(400).json({ error: "Unknown categoryId" });
        return;
      }
    }

    const rows = await db.transaction(async (tx) => {
      const updated = await tx.update(mediaTable)
        .set({ categoryId: categoryId ?? null })
        .where(inArray(mediaTable.id, ids))
        .returning({ id: mediaTable.id, storageKey: mediaTable.storageKey });
      await syncLegacyMetadata(tx, updated.map(row => row.storageKey), { categoryId: categoryId ?? null });
      return updated;
    });

    await audit({
      actorId: req.authedUser!.id,
      action: "media.bulk_category",
      entity: "media",
      entityId: ids[0] ?? "",
      diff: { ids, categoryId: categoryId ?? null, updated: rows.length },
    });

    res.json({ updated: rows.length });
  },
);

router.delete(
  "/cms/media/:id",
  requireAuth,
  requireRole("admin", "editor"),
  async (req, res) => {
    const row = await db.query.mediaTable.findFirst({
      where: eq(mediaTable.id, String(req.params.id)),
    });
    if (!row) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const sharedAsset = await db.query.assetsTable.findFirst({
      where: eq(assetsTable.storageKey, row.storageKey),
    });
    if (sharedAsset) {
      res.status(409).json({ error: "This file is also used by an older asset entry. In the Asset Library, filter the source to Legacy and remove that entry before deleting this media file." });
      return;
    }
    if (row.speFileId) {
      try {
        await objectStorageService.deleteObject({
          storageKey: row.storageKey,
          speFileId: row.speFileId,
          speContainerId: row.speContainerId ?? undefined,
        });
      } catch (err) {
        req.log.warn(
          { err, mediaId: row.id, speFileId: row.speFileId, speContainerId: row.speContainerId },
          "Failed to delete SPE object on media row delete",
        );
      }
    }
    if (row.storageKey.startsWith("/objects/")) {
      try {
        const ref = await objectStorageService.getObjectEntityFile(row.storageKey);
        await objectStorageService.deleteObject(ref);
      } catch (err) {
        req.log.warn(
          { err, mediaId: row.id, storageKey: row.storageKey },
          "Failed to delete GCS object on media row delete",
        );
      }
    }
    await db.delete(mediaTable).where(eq(mediaTable.id, row.id));
    await audit({
      actorId: req.authedUser!.id,
      action: "media.delete",
      entity: "media",
      entityId: row.id,
    });
    res.status(204).end();
  },
);

export default router;
