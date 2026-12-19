// Backfill `media.original_name` for non-image media (PDFs, Office files,
// video…) so the document picker shows a real file name instead of the
// storage key's trailing UUID.
//
// Sources, best first:
//   1. A white paper that references the row (`white_papers.document_media_id`)
//      → the white paper's title.
//   2. A collateral resource that references the row
//      (`collateral_resources.media_id`) → the collateral title (plus the
//      resource label when it adds information).
//   3. The legacy `assets` row with the same storage key → its upload name.
//   4. The SharePoint Embedded item name (only when the row has been mirrored
//      to SPE and the name is not itself an id/UUID).
//   5. The row's alt text, when it is not just a storage-id placeholder.
// Titles get the file extension implied by the MIME type so downloads keep a
// sensible name.
//
// Idempotent: only rows whose original_name is NULL/blank (or is exactly the
// storage key's trailing segment) are touched, and a row with no usable source
// is left unchanged and reported.
//
// Usage:
//   pnpm --filter @workspace/api-server backfill:media-document-names [--dry-run] [--no-spe]
//
// Production (run once after merge, from the workspace shell):
//   DATABASE_URL="<production database url>" NODE_ENV=production \
//     pnpm --filter @workspace/api-server backfill:media-document-names --dry-run
//   …review the output, then re-run without --dry-run.
// The SPE lookup needs the same Entra/SPE secrets the app uses; pass --no-spe
// to skip it when those are not available in the shell.

import { and, eq, inArray, isNull, not, or, sql } from "drizzle-orm";
import {
  db,
  pool,
  mediaTable,
  whitePapersTable,
  collateralTable,
  collateralResourcesTable,
  assetsTable,
} from "@workspace/db";
import { chooseDocumentName, type NameSources } from "../lib/mediaDocumentNames";

async function speNameLookup(enabled: boolean) {
  if (!enabled) return null;
  try {
    const { speFileStorage } = await import("../lib/storage/spe/fileStorage");
    await speFileStorage.resolveContainerId();
    return async (itemId: string, containerId: string | null) => {
      try {
        return (await speFileStorage.getMetadata(itemId, containerId ?? undefined)).name;
      } catch (err) {
        console.warn(`  SPE lookup failed for ${itemId}: ${(err as Error).message}`);
        return null;
      }
    };
  } catch (err) {
    console.warn(`SPE not available; skipping SPE item names (${(err as Error).message})`);
    return null;
  }
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const useSpe = !process.argv.includes("--no-spe");

  const rows = await db
    .select({
      id: mediaTable.id,
      storageKey: mediaTable.storageKey,
      mime: mediaTable.mime,
      altText: mediaTable.altText,
      originalName: mediaTable.originalName,
      speFileId: mediaTable.speFileId,
      speContainerId: mediaTable.speContainerId,
    })
    .from(mediaTable)
    .where(
      and(
        or(isNull(mediaTable.mime), not(sql`${mediaTable.mime} ilike 'image/%'`)),
        or(
          isNull(mediaTable.originalName),
          sql`length(trim(${mediaTable.originalName})) = 0`,
          sql`${mediaTable.originalName} = regexp_replace(${mediaTable.storageKey}, '^.*/', '')`,
        ),
      ),
    );

  console.log(`Candidates (non-image media without a real name): ${rows.length}${dryRun ? " [dry run]" : ""}`);
  if (rows.length === 0) {
    await pool.end();
    return;
  }

  const ids = rows.map((r) => r.id);
  const keys = rows.map((r) => r.storageKey);
  const [whitePapers, collateral, legacy] = await Promise.all([
    db
      .select({ mediaId: whitePapersTable.documentMediaId, title: whitePapersTable.title })
      .from(whitePapersTable)
      .where(inArray(whitePapersTable.documentMediaId, ids)),
    db
      .select({
        mediaId: collateralResourcesTable.mediaId,
        title: collateralTable.title,
        label: collateralResourcesTable.label,
      })
      .from(collateralResourcesTable)
      .innerJoin(collateralTable, eq(collateralTable.id, collateralResourcesTable.collateralId))
      .where(inArray(collateralResourcesTable.mediaId, ids)),
    db
      .select({ storageKey: assetsTable.storageKey, originalName: assetsTable.originalName })
      .from(assetsTable)
      .where(inArray(assetsTable.storageKey, keys)),
  ]);
  const wpBy = new Map(whitePapers.map((w) => [w.mediaId, w.title]));
  const colBy = new Map(collateral.map((c) => [c.mediaId, c]));
  const legacyBy = new Map(legacy.map((a) => [a.storageKey, a.originalName]));
  const speName = await speNameLookup(useSpe);

  let updated = 0;
  let unresolved = 0;
  for (const row of rows) {
    const col = colBy.get(row.id);
    const sources: NameSources = {
      whitePaperTitle: wpBy.get(row.id),
      collateralTitle: col?.title,
      collateralLabel: col?.label,
      legacyAssetName: legacyBy.get(row.storageKey),
      altText: row.altText,
    };
    let name = chooseDocumentName(sources, row.mime);
    if (!name && speName && row.speFileId) {
      sources.speItemName = await speName(row.speFileId, row.speContainerId);
      name = chooseDocumentName(sources, row.mime);
    }
    if (!name) {
      unresolved++;
      console.log(`  ? ${row.id} ${row.storageKey} (${row.mime ?? "unknown type"}) — no usable name source`);
      continue;
    }
    console.log(`  ${dryRun ? "would set" : "set"} ${row.id} → ${name}`);
    if (!dryRun) {
      await db
        .update(mediaTable)
        .set({ originalName: name })
        .where(eq(mediaTable.id, row.id));
    }
    updated++;
  }

  console.log(
    `Done. ${dryRun ? "would update" : "updated"}=${updated}; unresolved=${unresolved}; candidates=${rows.length}.`,
  );
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
