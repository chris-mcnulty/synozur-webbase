// AI-suggested titles and tags for media-library images (provider chosen in
// imageVision.ts: Microsoft Foundry, or the owner-approved Replit Anthropic).
// The image is read through the site's own storage route as a resized JPEG,
// so SPE- and GCS-backed rows (and the public-image cache) behave exactly as
// they do for visitors.
import sharp from "sharp";
import { and, eq, like, or, sql } from "drizzle-orm";
import { db, mediaTable, type Media } from "@workspace/db";
import type { ImageSuggestion } from "./foundryVision";
import { activeVisionProvider, suggestTitleAndTags } from "./imageVision";
import { logger } from "./logger";

export const SUGGEST_IMAGE_WIDTH = 1024;

// ---------------------------------------------------------------------------
// Placeholder detection. Mirrors `isPlaceholderTitle` in
// artifacts/synozur/src/lib/media-labels.ts — keep the two in step so the
// bulk run targets exactly the images the UI flags as "Needs a title".
// ---------------------------------------------------------------------------
const PLACEHOLDER_PREFIX_RE = /^(Image|Document|File):\s*/i;
const UUID_RE = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;
const RAW_FILE_NAME_RES: RegExp[] = [
  /^AdobeStock_\d+/i,
  /^(iStock|GettyImages|shutterstock)[-_ ]?\d+/i,
  /^(IMG|DSC|DSCN|PXL|MVIMG|DJI)[-_ ]?\d+/i,
  /^Slide\s?\d+$/i,
  /^Screen\s?shot\b/i,
  /^Untitled( image)?$/i,
  /^image\d*$/i,
];

function stripExtension(name: string): string {
  return name.replace(/\.[A-Za-z0-9]{1,5}$/, "");
}

function isRawName(value: string): boolean {
  const base = stripExtension(value.trim());
  if (!base) return true;
  if (UUID_RE.test(base)) return true;
  if (/^[A-Za-z0-9_-]{24,}$/.test(base) && !/\s/.test(base)) return true;
  return RAW_FILE_NAME_RES.some((re) => re.test(base));
}

export function isPlaceholderTitle(item: {
  altText?: string | null;
  originalName?: string | null;
}): boolean {
  const alt = item.altText?.trim() ?? "";
  if (!alt) return true;
  if (PLACEHOLDER_PREFIX_RE.test(alt)) return true;
  // Imported titles that are just a source URL ("wix:https://…", "https://…").
  if (/^(wix:|https?:\/\/)\S*$/i.test(alt)) return true;
  if (isRawName(alt)) return true;
  const original = item.originalName?.trim();
  if (original && (alt === original || alt === stripExtension(original))) return true;
  return false;
}

export function isImageMedia(row: Pick<Media, "mime">): boolean {
  const mime = (row.mime ?? "").toLowerCase();
  return mime.startsWith("image/") && !mime.includes("svg");
}

// Only canonical, server-owned upload keys are readable: `/objects/uploads/<id>`
// with a single safe path segment. Arbitrary http(s) URLs stored on a row are
// never fetched, so a contributor cannot point the server at loopback,
// private-network or metadata-service addresses.
const CANONICAL_UPLOAD_KEY_RE = /^\/objects\/uploads\/[A-Za-z0-9._-]+$/;

/** Server-owned storage path for this row, or null when it has none. */
export function storageSourceFor(row: Pick<Media, "storageKey">): string | null {
  const key = row.storageKey;
  if (!CANONICAL_UPLOAD_KEY_RE.test(key) || key.includes("..")) return null;
  return `/api/storage${key}`;
}

/** Load the image as a JPEG no wider than SUGGEST_IMAGE_WIDTH. */
export async function loadImageJpeg(row: Pick<Media, "storageKey">): Promise<Buffer> {
  const source = storageSourceFor(row);
  if (!source) throw new Error("Image is not stored in the media library's own storage");
  const port = Number(process.env.PORT);
  if (!Number.isInteger(port) || port <= 0) {
    throw new Error("PORT is not set; cannot read from the storage route");
  }
  // Fixed loopback host + our own route; redirects are refused outright.
  const url = `http://127.0.0.1:${port}${source}?w=${SUGGEST_IMAGE_WIDTH}&fmt=jpeg`;
  const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`Could not read image (${res.status})`);
  const buf = Buffer.from(await res.arrayBuffer());
  return sharp(buf)
    .rotate()
    .resize({ width: SUGGEST_IMAGE_WIDTH, height: SUGGEST_IMAGE_WIDTH, fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 80 })
    .toBuffer();
}

/** File name worth passing to the model as a hint (null when it's an id). */
function hintFor(row: Pick<Media, "originalName">): string | null {
  const name = row.originalName?.trim();
  if (!name || isRawName(name)) return null;
  return name;
}

export async function suggestForMedia(row: Media): Promise<ImageSuggestion> {
  const jpeg = await loadImageJpeg(row);
  return suggestTitleAndTags(jpeg, { hint: hintFor(row) });
}

// ---------------------------------------------------------------------------
// Bulk backfill
// ---------------------------------------------------------------------------

/** Ids of image rows whose title is still a placeholder (oldest first). */
export async function listPlaceholderImageIds(): Promise<string[]> {
  const rows = await db
    .select({
      id: mediaTable.id,
      altText: mediaTable.altText,
      originalName: mediaTable.originalName,
      mime: mediaTable.mime,
    })
    .from(mediaTable)
    .where(
      and(
        like(sql`lower(coalesce(${mediaTable.mime}, ''))`, "image/%"),
        sql`lower(coalesce(${mediaTable.mime}, '')) not like '%svg%'`,
      ),
    )
    .orderBy(mediaTable.createdAt);
  return rows.filter((r) => isPlaceholderTitle(r)).map((r) => r.id);
}

export type BulkOutcome = "updated" | "skipped" | "failed";

export interface BulkItemResult {
  id: string;
  outcome: BulkOutcome;
  reason?: string;
  title?: string;
  tags?: string[];
}

/**
 * Generate and save a suggestion for one row, but only when its title is
 * still a placeholder. Tags are written only when the row has none, so
 * editor-written titles and tags are never overwritten. The UPDATE is
 * conditional on the title being unchanged, so an editor saving a title
 * while the model is running wins.
 */
export async function backfillOne(
  id: string,
  suggest: (row: Media) => Promise<ImageSuggestion> = suggestForMedia,
): Promise<BulkItemResult> {
  const row = await db.query.mediaTable.findFirst({ where: eq(mediaTable.id, id) });
  if (!row) return { id, outcome: "skipped", reason: "not found" };
  if (!isImageMedia(row)) return { id, outcome: "skipped", reason: "not an image" };
  if (!isPlaceholderTitle(row)) return { id, outcome: "skipped", reason: "title already edited" };

  let suggestion: ImageSuggestion;
  try {
    suggestion = await suggest(row);
  } catch (err) {
    return { id, outcome: "failed", reason: err instanceof Error ? err.message : String(err) };
  }

  const updates: Partial<typeof mediaTable.$inferInsert> = { altText: suggestion.title };
  const fillTags = (row.tags ?? []).length === 0 && suggestion.tags.length > 0;
  if (fillTags) updates.tags = suggestion.tags;

  const [saved] = await db
    .update(mediaTable)
    .set(updates)
    .where(
      and(
        eq(mediaTable.id, id),
        eq(mediaTable.altText, row.altText),
        // Tags guard only matters when we're writing tags.
        fillTags
          ? or(sql`${mediaTable.tags} is null`, sql`cardinality(${mediaTable.tags}) = 0`)
          : undefined,
      ),
    )
    .returning({ id: mediaTable.id });
  if (!saved) return { id, outcome: "skipped", reason: "edited while generating" };
  return {
    id,
    outcome: "updated",
    title: suggestion.title,
    tags: fillTags ? suggestion.tags : row.tags ?? [],
  };
}

/** Run `fn` over `items` with at most `limit` in flight; preserves order. */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return results;
}

// ---------------------------------------------------------------------------
// Upload-time suggestion
// ---------------------------------------------------------------------------

/**
 * Fire-and-forget suggestion for a freshly registered upload. Runs only when
 * an AI vision provider is configured and the row is a raster image whose
 * title is still a placeholder; otherwise it does nothing and returns null.
 * Saving goes through `backfillOne`, so a title or tags the editor sets while
 * the model is running are never overwritten. Never throws — failures are
 * logged. The returned promise exists for tests; callers needn't await it.
 */
export function suggestOnUpload(
  row: Pick<Media, "id" | "mime" | "altText" | "originalName">,
  opts: {
    configured?: boolean;
    suggest?: (row: Media) => Promise<ImageSuggestion>;
    log?: { info: (obj: object, msg: string) => void; warn: (obj: object, msg: string) => void };
  } = {},
): Promise<BulkItemResult> | null {
  const configured = opts.configured ?? activeVisionProvider() !== null;
  if (!configured) return null;
  if (!isImageMedia(row) || !isPlaceholderTitle(row)) return null;
  const log = opts.log ?? logger;
  return backfillOne(row.id, opts.suggest).then(
    (result) => {
      if (result.outcome === "failed") {
        log.warn({ mediaId: row.id, reason: result.reason }, "upload AI title/tag suggestion failed");
      } else {
        log.info(
          { mediaId: row.id, outcome: result.outcome, reason: result.reason },
          "upload AI title/tag suggestion finished",
        );
      }
      return result;
    },
    (err: unknown) => {
      log.warn({ err, mediaId: row.id }, "upload AI title/tag suggestion crashed");
      return {
        id: row.id,
        outcome: "failed" as const,
        reason: err instanceof Error ? err.message : String(err),
      };
    },
  );
}
