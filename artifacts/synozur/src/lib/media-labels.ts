// Display helpers shared by the media picker and the Asset Library page so
// both screens name, flag and describe library items the same way.

type Labelled = {
  altText?: string | null;
  originalName?: string | null;
  storageKey: string;
  mime?: string | null;
};

const PLACEHOLDER_PREFIX_RE = /^(Image|Document|File):\s*/i;
const UUID_RE = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;
// Camera, stock-library, slide-export and screenshot names: not titles.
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

/**
 * True when the item's title (alt text) is still an upload placeholder —
 * "Image: …", a raw file/stock/camera id, or just the file name — rather
 * than words an editor wrote.
 */
export function isPlaceholderTitle(item: Pick<Labelled, "altText" | "originalName">): boolean {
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

/** The storage key's trailing segment (often a UUID). Never shown as a name. */
function storageTail(storageKey: string): string {
  return storageKey.split("/").filter(Boolean).pop() ?? "";
}

/**
 * Human-readable name for a tile caption / tooltip.
 * Images: the title (alt text, placeholder prefix removed), then the file name.
 * Documents & video: the file name first (that's what editors recognise),
 * then the title.
 */
export function mediaDisplayName(item: Labelled): string {
  const isImage = (item.mime ?? "").startsWith("image/");
  const alt = item.altText?.trim().replace(PLACEHOLDER_PREFIX_RE, "").trim() ?? "";
  const original = item.originalName?.trim() ?? "";
  const tail = storageTail(item.storageKey);
  const usable = (v: string) => Boolean(v) && v !== tail && !UUID_RE.test(stripExtension(v));
  const order = isImage ? [alt, original] : [original, alt];
  for (const candidate of order) if (usable(candidate)) return candidate;
  return isImage ? "Untitled image" : "Untitled document";
}

/** Short file-type label for document tiles ("PDF", "DOCX", …). */
export function fileTypeLabel(item: Pick<Labelled, "mime" | "originalName">): string {
  const ext = item.originalName?.match(/\.([A-Za-z0-9]{1,5})$/)?.[1];
  if (ext) return ext.toUpperCase();
  const mime = (item.mime ?? "").toLowerCase();
  if (mime === "application/pdf") return "PDF";
  if (mime.includes("wordprocessingml") || mime === "application/msword") return "DOC";
  if (mime.includes("presentationml") || mime.includes("powerpoint")) return "PPT";
  if (mime.includes("spreadsheetml") || mime.includes("excel")) return "XLS";
  if (mime.startsWith("video/")) return "VIDEO";
  if (mime === "text/csv") return "CSV";
  if (mime.startsWith("text/")) return "TXT";
  if (mime.includes("zip")) return "ZIP";
  return "FILE";
}

/** Parse a comma-separated tag input into clean, de-duplicated tags. */
export function parseTagInput(value: string, existing: readonly string[] = []): string[] {
  const seen = new Set(existing.map((t) => t.toLowerCase()));
  const out = [...existing];
  for (const raw of value.split(",")) {
    const tag = raw.replace(/\s+/g, " ").trim().slice(0, 60);
    if (!tag || seen.has(tag.toLowerCase())) continue;
    seen.add(tag.toLowerCase());
    out.push(tag);
  }
  return out.slice(0, 30);
}
