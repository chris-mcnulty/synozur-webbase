import sharp from "sharp";

export const REPLACEMENT_LIMIT_BYTES = 50 * 1024 * 1024;

/** Publish only a fully uploaded file; only discard the *new* file on failure. */
export async function stageAndPublishReplacement<T>(actions: {
  upload: () => Promise<T>;
  publish: (file: T) => Promise<boolean>;
  discard: (file: T) => Promise<void>;
}): Promise<{ file: T; committed: boolean }> {
  const file = await actions.upload();
  let committed = false;
  try {
    committed = await actions.publish(file);
    return { file, committed };
  } finally {
    if (!committed) await actions.discard(file);
  }
}

/** Same-type replacement prevents existing embeds from changing kind. */
export async function validateAssetReplacement(
  existing: { mime: string | null; originalName: string | null },
  filename: string,
  declaredType: string,
  bytes: Buffer,
): Promise<{ mime: string; width: number | null; height: number | null }> {
  if (!bytes.length || bytes.length > REPLACEMENT_LIMIT_BYTES) {
    throw new Error("Choose a non-empty file no larger than 50 MB.");
  }
  if (!filename.trim() || filename.length > 255 || /[\\/\u0000-\u001f]/.test(filename)) {
    throw new Error("Choose a file with a valid filename.");
  }
  const oldMime = (existing.mime ?? "").split(";")[0]!.trim().toLowerCase();
  const mime = declaredType.split(";")[0]!.trim().toLowerCase();
  const wasPdf = oldMime === "application/pdf" || /\.pdf$/i.test(existing.originalName ?? "");
  if (wasPdf) {
    if (!/\.pdf$/i.test(filename) ||
        !["application/pdf", "application/octet-stream"].includes(mime) ||
        !bytes.subarray(0, 1024).includes(Buffer.from("%PDF-"))) {
      throw new Error("A PDF can only be replaced with another valid PDF.");
    }
    return { mime: "application/pdf", width: null, height: null };
  }
  if (!oldMime || oldMime === "application/octet-stream" || mime !== oldMime) {
    throw new Error("The replacement must have the same file type as the original.");
  }
  if (mime.startsWith("image/")) {
    const formats: Record<string, string> = {
      "image/jpeg": "jpeg", "image/png": "png", "image/webp": "webp",
      "image/gif": "gif", "image/avif": "heif", "image/tiff": "tiff",
    };
    if (!formats[mime]) throw new Error("This image format does not support replacement.");
    try {
      const image = sharp(bytes, { limitInputPixels: 40_000_000 });
      const metadata = await image.metadata();
      if (metadata.format !== formats[mime]) throw new Error("Image type mismatch");
      // Decode the image as well as inspecting its header.
      await image.stats();
      return { mime, width: metadata.width ?? null, height: metadata.height ?? null };
    } catch {
      throw new Error("The replacement is not a valid image of the original file type.");
    }
  }
  if (!/^(text\/(plain|csv)|video\/(mp4|quicktime|webm)|audio\/(mpeg|mp4|wav|x-wav|ogg)|application\/(pdf|zip|x-zip-compressed|msword|vnd\.openxmlformats-officedocument\.[a-z.]+|vnd\.ms-[a-z.]+))$/.test(mime)) {
    throw new Error("This file type does not support replacement.");
  }
  return { mime, width: null, height: null };
}
