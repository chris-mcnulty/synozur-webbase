import express, { Router } from "express";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { db, assetsTable, mediaTable } from "@workspace/db";
import { requireAuth, requireRole } from "../middlewares/auth";
import { SpeAssetStorageBackend } from "../lib/storage/speBackend";
import { audit } from "../lib/audit";
import { stageAndPublishReplacement, validateAssetReplacement } from "../lib/assetReplacement";
import { GetLibraryAssetUsageParams, GetLibraryAssetUsageResponse } from "@workspace/api-zod";
import { findAssetUsage } from "../lib/assetUsage";

const router = Router();
const storage = new SpeAssetStorageBackend();

router.get(
  "/cms/library-assets/:source/:id/usage",
  requireAuth,
  requireRole("admin", "editor"),
  async (req, res): Promise<void> => {
    res.setHeader("Cache-Control", "private, no-store");
    const params = GetLibraryAssetUsageParams.safeParse(req.params);
    if (!params.success ||
        (params.data.source === "media"
          ? !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.data.id)
          : !/^[1-9]\d*$/.test(params.data.id) || Number(params.data.id) > 2147483647)) {
      res.status(400).json({ error: "Invalid asset identifier." });
      return;
    }
    try {
      const usage = await findAssetUsage(params.data.source, params.data.id, `${req.protocol}://${req.get("host")}`);
      if (!usage) {
        res.status(404).json({ error: "Asset not found." });
        return;
      }
      res.json(GetLibraryAssetUsageResponse.parse(usage));
    } catch (err) {
      req.log.error({ err }, "Asset usage lookup failed");
      res.status(500).json({ error: "Could not load affected content. Retry before replacing the file." });
    }
  },
);

router.put(
  "/cms/library-assets/:source/:id/file",
  requireAuth,
  requireRole("admin", "editor"),
  express.raw({ type: "application/octet-stream", limit: "50mb" }),
  async (req, res) => {
    const source = String(req.params.source);
    const id = String(req.params.id);
    if (!["media", "asset"].includes(source) ||
        (source === "media"
          ? !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
          : !/^[1-9]\d*$/.test(id) || Number(id) > 2147483647)) {
      res.status(400).json({ error: "Invalid asset identifier." });
      return;
    }
    const row = source === "media"
      ? await db.query.mediaTable.findFirst({ where: eq(mediaTable.id, id) })
      : await db.query.assetsTable.findFirst({ where: eq(assetsTable.id, Number(id)) });
    if (!row) {
      res.status(404).json({ error: "Asset not found." });
      return;
    }
    const sharedMedia = source === "asset"
      ? await db.query.mediaTable.findFirst({ where: eq(mediaTable.storageKey, row.storageKey) })
      : null;
    const effectiveRow = sharedMedia ?? row;
    // Only stable application-served object URLs support safe replacement.
    const publicUrl = "publicUrl" in effectiveRow ? effectiveRow.publicUrl : null;
    if (!row.storageKey.startsWith("/objects/") ||
        (publicUrl && publicUrl !== row.storageKey &&
          publicUrl !== `/api/storage${row.storageKey}`)) {
      res.status(409).json({ error: "This asset does not use a replaceable local download URL." });
      return;
    }
    let filename: string;
    let metadata: Awaited<ReturnType<typeof validateAssetReplacement>>;
    try {
      filename = decodeURIComponent(req.get("x-file-name") ?? "");
      if (!Buffer.isBuffer(req.body)) throw new Error("Upload the replacement as file bytes.");
      metadata = await validateAssetReplacement(
        { mime: "mime" in effectiveRow ? effectiveRow.mime : effectiveRow.mimeType, originalName: effectiveRow.originalName },
        filename, req.get("x-file-type") ?? "", req.body,
      );
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Invalid replacement file." });
      return;
    }
    // Upload to a unique SPE path first. Never overwrite or delete the current
    // file: failed uploads and concurrent edits cannot destroy the original.
    try {
      const result = await stageAndPublishReplacement({
        upload: () => storage.uploadObject({
          body: req.body, filename, contentType: metadata.mime,
          documentType: "media", ownerId: `${source}-${id}-${randomUUID()}`,
          uploadedByUserId: req.authedUser!.id,
        }),
        publish: async (uploaded) => {
          if (!uploaded.speFileId || !uploaded.speContainerId) throw new Error("SharePoint did not return a complete file reference.");
          const overlay = {
            speFileId: uploaded.speFileId, speContainerId: uploaded.speContainerId,
            replacedAt: new Date(), originalName: filename,
          };
          return db.transaction(async (tx) => {
            await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${row.storageKey}, 0))`);
            const target = source === "media"
              ? await tx.query.mediaTable.findFirst({ where: eq(mediaTable.id, id) })
              : await tx.query.assetsTable.findFirst({ where: eq(assetsTable.id, Number(id)) });
            if (!target) return false;
            const currentMedia = await tx.query.mediaTable.findFirst({ where: eq(mediaTable.storageKey, row.storageKey) });
            const current = currentMedia ?? target;
            if (current.speFileId !== effectiveRow.speFileId) return false;
            // A selected legacy asset and its UUID reference describe the
            // same file. Switch both pointers atomically, keeping all links valid.
            await tx.update(mediaTable).set({
              ...overlay, mime: metadata.mime, byteSize: req.body.length,
              width: metadata.width, height: metadata.height,
            }).where(eq(mediaTable.storageKey, row.storageKey));
            await tx.update(assetsTable).set({
              ...overlay, filename, mimeType: metadata.mime, size: req.body.length,
            }).where(eq(assetsTable.storageKey, row.storageKey));
            return true;
          });
        },
        discard: async (uploaded) => {
          try { await storage.deleteObject(uploaded); }
          catch (err) { req.log.warn({ err }, "Failed to clean up uncommitted replacement"); }
        },
      });
      if (!result.committed) {
        res.status(409).json({ error: "This asset changed during the upload. Reload it before replacing again." });
        return;
      }
      try {
        await audit({
          actorId: req.authedUser!.id, action: "asset.file.replace",
          entity: source, entityId: id,
          diff: {
            before: { speFileId: row.speFileId, speContainerId: row.speContainerId, originalName: row.originalName },
            after: { speFileId: result.file.speFileId, speContainerId: result.file.speContainerId, originalName: filename, byteSize: req.body.length, mime: metadata.mime },
          },
        });
      } catch (err) {
        req.log.error({ err, source, id }, "Replacement succeeded but audit logging failed");
      }
      res.sendStatus(204);
    } catch (err) {
      req.log.error({ err, source, id }, "Asset replacement failed");
      res.status(502).json({ error: "Replacement failed. The existing file has not been changed." });
    }
  },
);

export default router;
