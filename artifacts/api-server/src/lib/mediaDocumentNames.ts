// Name selection for non-image media rows that have no stored file name.
// Used by scripts/backfillMediaDocumentNames.ts; kept DB-free so it can be
// unit-tested.

const UUID_RE = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;
const ID_LIKE_RE = /^[A-Za-z0-9!_-]{20,}$/; // Graph drive item ids, raw tokens

const EXTENSIONS: Record<string, string> = {
  "application/pdf": ".pdf",
  "application/msword": ".doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
  "application/vnd.ms-excel": ".xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx",
  "application/vnd.ms-powerpoint": ".ppt",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": ".pptx",
  "text/plain": ".txt",
  "text/csv": ".csv",
  "video/mp4": ".mp4",
  "video/webm": ".webm",
  "video/quicktime": ".mov",
};

/** True when a name is just an id (UUID, token) rather than something a person wrote. */
export function isIdLikeName(name: string): boolean {
  const base = name.trim().replace(/\.[A-Za-z0-9]{1,5}$/, "");
  return !base || UUID_RE.test(base) || ID_LIKE_RE.test(base);
}

/** Turn a title into a file name with the extension implied by the MIME type. */
export function fileNameFromTitle(title: string, mime: string | null): string {
  const clean = title.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 150);
  const ext = EXTENSIONS[(mime ?? "").toLowerCase().split(";")[0].trim()] ?? "";
  if (!ext || clean.toLowerCase().endsWith(ext)) return clean;
  return `${clean}${ext}`;
}

export type NameSources = {
  whitePaperTitle?: string | null;
  collateralTitle?: string | null;
  collateralLabel?: string | null;
  legacyAssetName?: string | null;
  speItemName?: string | null;
  altText?: string | null;
};

/** Pick the best available document name, or null when nothing is usable. */
export function chooseDocumentName(sources: NameSources, mime: string | null): string | null {
  const wp = sources.whitePaperTitle?.trim();
  if (wp) return fileNameFromTitle(wp, mime);
  const ct = sources.collateralTitle?.trim();
  if (ct) {
    const label = sources.collateralLabel?.trim();
    const generic = !label || /^(download|view|open|file|document|pdf)\b/i.test(label)
      || label.toLowerCase() === ct.toLowerCase();
    return fileNameFromTitle(generic ? ct : `${ct} - ${label}`, mime);
  }
  const legacy = sources.legacyAssetName?.trim();
  if (legacy && !isIdLikeName(legacy)) return legacy;
  const spe = sources.speItemName?.trim();
  if (spe && !isIdLikeName(spe)) return spe;
  const alt = sources.altText?.replace(/^(Image|Document|File):\s*/i, "").trim();
  if (alt && !isIdLikeName(alt) && alt.toLowerCase() !== "untitled") return fileNameFromTitle(alt, mime);
  return null;
}

