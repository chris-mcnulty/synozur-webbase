import type { LibraryAssetItem, MediaItem } from "@workspace/api-client-react";

export type PickerMedia = MediaItem & {
  librarySource: LibraryAssetItem["source"];
  libraryId: string;
  replacedAt?: string | null;
};

export function toPickerMedia(item: LibraryAssetItem): PickerMedia {
  return {
    ...item,
    id: item.source === "asset" ? `asset:${item.id}` : item.id,
    librarySource: item.source,
    libraryId: item.id,
    altText: item.altText || item.originalName || "Untitled file",
    publicUrl: item.publicUrl || (item.storageKey.startsWith("/objects/")
      ? `/api/storage${item.storageKey}` : item.storageKey),
    createdAt: item.uploadedAt,
  };
}
