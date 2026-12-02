/**
 * Release preflight for landing-page imports.
 *
 * Landing-page content (CMS rows) and the code that renders it ship
 * separately. A page exported from a newer environment can reference block
 * types or bundled `/images/...` photos that the receiving environment's
 * code release doesn't have yet. Without this check the import either
 * fails with a generic Zod "invalid discriminator" error, or — worse —
 * saves successfully and then renders broken images.
 *
 * `preflightLandingPageImport` runs against the raw request body before the
 * strict schema parse and reports, in plain language, which block types,
 * section settings (fields or choices on known block types) and image paths
 * this release is missing. Pure apart from the injected
 * `imageExists` probe, so it's unit-testable without Express or a DB.
 */

import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import { StructuralBlockSchema } from "./landingPagesSchema";

export const NEEDS_NEWER_RELEASE_CODE = "NEEDS_NEWER_RELEASE" as const;

/** Block types this code release knows how to validate and render. */
export const KNOWN_BLOCK_TYPES: ReadonlySet<string> = new Set(
  StructuralBlockSchema.options.map((opt) => opt.shape.type.value),
);

/** URL prefix for photos bundled with the public site's code release. */
const BUNDLED_IMAGE_PREFIX = "/images/";

export interface ImportPreflightResult {
  missingBlockTypes: string[];
  /**
   * Settings on known section types that this release doesn't understand,
   * e.g. `cardGrid.cardStyle` (unknown field) or
   * `cardGrid.cardStyle = "comparison"` (unknown choice). Without this the
   * strict parse would silently strip unknown fields (losing the setting)
   * or fail with a generic enum error.
   */
  missingSettings: string[];
  missingImages: string[];
}

export interface ImportPreflightFailure extends ImportPreflightResult {
  error: string;
  code: typeof NEEDS_NEWER_RELEASE_CODE;
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

/** Strip query/hash and return the path if it points at a bundled image. */
export function bundledImagePath(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed.startsWith(BUNDLED_IMAGE_PREFIX)) return null;
  return trimmed.split(/[?#]/, 1)[0] ?? "";
}

// Root-relative `/images/...` references embedded in HTML or CSS (e.g. a
// rich-text `bodyHtml` with `<img src="/images/x.jpg">`, a `srcset` list, or
// `url(/images/x.jpg)`). The leading boundary keeps absolute URLs such as
// https://example.com/images/x.jpg out — those aren't bundled assets.
const EMBEDDED_IMAGE_RE = /(?:^|["'\s(=,])(\/images\/[^"'\s()<>,?#]+)/g;

function collectBundledImages(value: unknown, out: Set<string>): void {
  if (typeof value === "string") {
    const p = bundledImagePath(value);
    if (p) out.add(p);
    for (const m of value.matchAll(EMBEDDED_IMAGE_RE)) {
      if (m[1]) out.add(m[1]);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const v of value) collectBundledImages(v, out);
    return;
  }
  const rec = asRecord(value);
  if (rec) for (const v of Object.values(rec)) collectBundledImages(v, out);
}

const BLOCK_SCHEMAS: ReadonlyMap<string, z.ZodTypeAny> = new Map(
  StructuralBlockSchema.options.map((opt) => [opt.shape.type.value, opt as z.ZodTypeAny]),
);

function unwrapSchema(schema: z.ZodTypeAny): z.ZodTypeAny {
  let s = schema;
  for (;;) {
    if (s instanceof z.ZodOptional || s instanceof z.ZodNullable) s = s.unwrap();
    else if (s instanceof z.ZodDefault) s = s.removeDefault();
    else if (s instanceof z.ZodEffects) s = s.innerType();
    else return s;
  }
}

/**
 * Walk a raw value against the schema this release would parse it with and
 * record object keys the schema doesn't declare (which zod would strip) and
 * enum values it doesn't list. Type mismatches are left to the strict parse.
 */
function collectUnknownSettings(
  value: unknown,
  schema: z.ZodTypeAny,
  path: string,
  out: Set<string>,
): void {
  if (value === null || value === undefined) return;
  const s = unwrapSchema(schema);
  if (s instanceof z.ZodObject) {
    const rec = asRecord(value);
    if (!rec) return;
    const shape = s.shape as Record<string, z.ZodTypeAny>;
    for (const [key, v] of Object.entries(rec)) {
      const child = shape[key];
      if (!child) {
        // A key explicitly set to null/undefined carries no setting to lose.
        if (v !== null && v !== undefined) out.add(`${path}.${key}`);
        continue;
      }
      collectUnknownSettings(v, child, `${path}.${key}`, out);
    }
    return;
  }
  if (s instanceof z.ZodArray) {
    if (Array.isArray(value)) {
      for (const v of value) collectUnknownSettings(v, s.element, path, out);
    }
    return;
  }
  if (s instanceof z.ZodEnum) {
    const options = s.options as readonly string[];
    if (typeof value === "string" && !options.includes(value)) {
      out.add(`${path} = ${JSON.stringify(value)}`);
    }
  }
}

export function preflightLandingPageImport(
  body: unknown,
  imageExists: ((path: string) => boolean) | null,
): ImportPreflightResult {
  const page = asRecord(asRecord(body)?.["page"]);
  const missingBlockTypes = new Set<string>();
  const missingSettings = new Set<string>();
  const images = new Set<string>();
  if (!page) return { missingBlockTypes: [], missingSettings: [], missingImages: [] };

  const blocks = Array.isArray(page["blocks"]) ? page["blocks"] : [];
  for (const block of blocks) {
    const type = asRecord(block)?.["type"];
    if (typeof type !== "string" || !type) continue;
    const schema = BLOCK_SCHEMAS.get(type);
    if (!schema) {
      missingBlockTypes.add(type);
      continue;
    }
    collectUnknownSettings(block, schema, type, missingSettings);
  }

  if (imageExists) {
    collectBundledImages(blocks, images);
    for (const key of ["heroImage", "ogImageUrl"]) {
      const v = page[key];
      if (typeof v === "string") collectBundledImages(v, images);
    }
  }
  // Traversal segments can never be a legitimate bundled asset.
  const missingImages = [...images].filter(
    (p) => p.split("/").some((seg) => seg === "..") || !imageExists!(p),
  );

  return {
    missingBlockTypes: [...missingBlockTypes].sort(),
    missingSettings: [...missingSettings].sort(),
    missingImages: missingImages.sort(),
  };
}

export function describePreflightFailure(
  result: ImportPreflightResult,
): ImportPreflightFailure | null {
  const { missingBlockTypes, missingSettings, missingImages } = result;
  if (
    missingBlockTypes.length === 0 &&
    missingSettings.length === 0 &&
    missingImages.length === 0
  ) {
    return null;
  }
  const parts: string[] = [];
  if (missingBlockTypes.length > 0) {
    parts.push(
      `it uses section type${missingBlockTypes.length === 1 ? "" : "s"} this site doesn't have yet (${missingBlockTypes.join(", ")})`,
    );
  }
  if (missingSettings.length > 0) {
    parts.push(
      `it uses section setting${missingSettings.length === 1 ? "" : "s"} this site doesn't support yet (${missingSettings.join(", ")})`,
    );
  }
  if (missingImages.length > 0) {
    parts.push(
      `it references bundled image${missingImages.length === 1 ? "" : "s"} that aren't in this release (${missingImages.join(", ")})`,
    );
  }
  return {
    error:
      `This page needs a newer site release: ${parts.join("; and ")}. ` +
      "Publish the code release that includes them first, then import again. Nothing was saved.",
    code: NEEDS_NEWER_RELEASE_CODE,
    missingBlockTypes,
    missingSettings,
    missingImages,
  };
}

/**
 * Locate the public site's static asset root(s). The api-server runs with
 * cwd = workspace root in production and cwd = artifacts/api-server in dev,
 * so probe both layouts and both source (`public`) and built
 * (`dist/public`) directories. Returns `null` when none can be found — the
 * caller then skips the image check rather than flagging every path.
 */
export function createBundledImageProbe(
  cwd: string = process.cwd(),
): ((path: string) => boolean) | null {
  const candidates = [
    resolve(cwd, "artifacts/synozur/public"),
    resolve(cwd, "artifacts/synozur/dist/public"),
    resolve(cwd, "../synozur/public"),
    resolve(cwd, "../synozur/dist/public"),
  ];
  const roots = [...new Set(candidates)].filter((dir) => {
    try {
      return statSync(resolve(dir, "images")).isDirectory();
    } catch {
      return false;
    }
  });
  if (roots.length === 0) return null;
  return (path: string) => {
    const rel = path.replace(/^\/+/, "");
    let decoded = rel;
    try {
      decoded = decodeURIComponent(rel);
    } catch {
      /* keep raw */
    }
    return roots.some((root) => {
      const full = resolve(root, decoded);
      if (!full.startsWith(root + "/")) return false;
      try {
        return existsSync(full) && statSync(full).isFile();
      } catch {
        return false;
      }
    });
  };
}
