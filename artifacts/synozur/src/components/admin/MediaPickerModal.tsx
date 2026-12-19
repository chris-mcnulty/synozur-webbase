import { useEffect, useState, useRef, useMemo } from "react";
import { ObjectUploader } from "@workspace/object-storage-web";
import { Search, Upload, Check, Copy, X, Tag, AlertTriangle, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  listLibraryAssets,
  selectLegacyLibraryAsset,
  useRegisterCmsMedia,
  useListAssetCategories,
  bulkSetMediaCategory,
  useUpdateCmsMedia,
  getListAssetCategoriesQueryKey,
  getListCmsMediaQueryKey,
  getListLibraryAssetsQueryKey,
} from "@workspace/api-client-react";
import type { MediaItem } from "@workspace/api-client-react";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { api } from "@/lib/api";
import { resolveStoragePath, withWidth } from "@/lib/media-url";
import {
  type AssetKind,
  isDocumentMime,
  isImageMime,
  isVideoMime,
  IMAGE_ACCEPT_TYPES,
  DOCUMENT_ACCEPT_TYPES,
  VIDEO_ACCEPT_TYPES,
} from "@/lib/asset-kind";
import { isPlaceholderTitle, mediaDisplayName } from "@/lib/media-labels";
import { MediaFileThumb, MediaImageThumb } from "@/components/admin/MediaThumb";
import { MediaTagEditor } from "@/components/admin/MediaTagEditor";
import { SuggestTitleTagsButton } from "@/components/admin/MediaAiSuggest";
import { ReplaceAssetFile } from "@/components/admin/ReplaceAssetFile";
import { useAdminAccess } from "@/components/admin/AdminGate";
import { toPickerMedia, type PickerMedia } from "@/lib/picker-media";

const BASE_PATH = (import.meta.env.BASE_URL || "/").replace(/\/$/, "");

const IMAGE_MAX_BYTES = 25 * 1024 * 1024;
const DOCUMENT_MAX_BYTES = 50 * 1024 * 1024;
const VIDEO_MAX_BYTES = 500 * 1024 * 1024;
const DEFAULT_MAX_BYTES = IMAGE_MAX_BYTES;

export function mediaUrl(
  m: string | { storageKey: string | null; publicUrl?: string | null },
  options?: { width?: number },
): string {
  let resolved = "";
  if (typeof m === "string") {
    if (!m) return "";
    resolved = resolveStoragePath(m);
  } else if (m.publicUrl) {
    resolved = resolveStoragePath(m.publicUrl);
  } else if (m.storageKey) {
    resolved = m.storageKey.startsWith("http")
      ? m.storageKey
      : `${BASE_PATH}/api/storage${m.storageKey}`;
  }
  if (!resolved) return "";
  return withWidth(resolved, options?.width);
}

function absoluteMediaUrl(m: MediaItem): string {
  const path = mediaUrl(m);
  if (!path) return "";
  if (path.startsWith("http://") || path.startsWith("https://")) return path;
  return `${window.location.origin}${path}`;
}

interface Props {
  open: boolean;
  onClose: () => void;
  onSelect: (media: MediaItem) => void;
  selectedId?: string | null;
  title?: string;
  categorySlug?: string;
  kind?: AssetKind;
}

const FILTER_ALL = "__all__";
const FILTER_NONE = "__none__";
const FILTER_UNCATEGORIZED = "__uncategorized__";

export function MediaPickerModal({
  open,
  onClose,
  onSelect,
  selectedId,
  title = "Media Library",
  categorySlug,
  kind,
}: Props) {
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>(FILTER_ALL);
  const [uploadCategoryId, setUploadCategoryId] = useState<string>(FILTER_NONE);
  const [picked, setPicked] = useState<string | null>(selectedId ?? null);
  const [lightboxItem, setLightboxItem] = useState<PickerMedia | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [savingLegacy, setSavingLegacy] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkCategoryId, setBulkCategoryId] = useState<string>(FILTER_NONE);
  const [copiedUrl, setCopiedUrl] = useState(false);
  // Saved edits from the lightbox, applied over the fetched list so the grid
  // reflects a rename / tag change immediately (before the refetch lands).
  const [edits, setEdits] = useState<Record<string, MediaItem>>({});
  const [titleDraft, setTitleDraft] = useState("");
  const [tagsDraft, setTagsDraft] = useState<string[]>([]);
  const [previewRevisions, setPreviewRevisions] = useState<Record<string, number>>({});
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Id of the image open in the detail view; AI suggestions for any other
  // image are ignored.
  const lightboxIdRef = useRef<string | null>(null);
  const initialFilterApplied = useRef(false);
  lightboxIdRef.current = lightboxItem?.id ?? null;
  const qc = useQueryClient();
  const { toast } = useToast();
  const { access } = useAdminAccess();

  function previewUrl(item: MediaItem, width?: number) {
    const resolved = mediaUrl(item, { width });
    const revision = previewRevisions[item.id];
    if (!revision || !resolved) return resolved;
    const url = new URL(resolved, window.location.origin);
    url.searchParams.set("v", String(revision));
    return url.toString();
  }

  const handleSearchChange = (value: string) => {
    setSearch(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => setDebouncedSearch(value), 350);
  };

  const { data: catsData } = useListAssetCategories({
    query: { queryKey: getListAssetCategoriesQueryKey(), enabled: open },
  });
  const categories = catsData?.items ?? [];

  const isUncategorized = categoryFilter === FILTER_UNCATEGORIZED;
  const resolvedCategoryId =
    categoryFilter === FILTER_ALL
      ? undefined
      : categoryFilter === FILTER_NONE || isUncategorized
        ? undefined
        : categoryFilter;

  const listParams = {
      pageSize: 100,
      ...(debouncedSearch ? { search: debouncedSearch } : {}),
      ...(isUncategorized ? { uncategorized: true } : {}),
      ...(resolvedCategoryId ? { categoryId: resolvedCategoryId } : {}),
      ...(kind ? { kind } : {}),
  };
  const { data, isLoading, isError, refetch, fetchNextPage, hasNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: [...getListLibraryAssetsQueryKey(listParams), "picker"],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => listLibraryAssets({ ...listParams, page: pageParam }),
    getNextPageParam: (lastPage, pages) =>
      pages.reduce((total, page) => total + page.items.length, 0) < lastPage.total ? pages.length + 1 : undefined,
    enabled: open,
  });

  async function selectItem(item: PickerMedia) {
    if (selecting) return;
    setSelecting(true);
    try {
      const selected = item.librarySource === "asset"
        ? await selectLegacyLibraryAsset(Number(item.libraryId))
        : item;
      onSelect(selected);
      setPicked(selected.id);
      setLightboxItem(null);
      onClose();
      void qc.invalidateQueries({ queryKey: getListLibraryAssetsQueryKey() });
      void qc.invalidateQueries({ queryKey: getListCmsMediaQueryKey() });
    } catch (error) {
      toast({ title: "Could not select file", description: error instanceof Error ? error.message : "Please try again.", variant: "destructive" });
    } finally {
      setSelecting(false);
    }
  }

  const register = useRegisterCmsMedia({
    mutation: {
      onSuccess: (m) => {
        setPicked(m.id);
        refetch();
      },
    },
  });

  const bulkMutation = useMutation({
      mutationFn: async ({ ids, categoryId }: { ids: string[]; categoryId: string | null }) => {
        const resolved: string[] = [];
        // Resolve sequentially to avoid flooding the reference endpoint. A failed
        // conversion never sends a partially resolved batch to the category API.
        for (const id of ids) {
          const row = id.startsWith("asset:")
            ? await selectLegacyLibraryAsset(Number(id.slice(6)))
            : null;
          resolved.push(row?.id ?? id);
          if (row) {
            setSelectedIds(previous => {
              const next = new Set(previous);
              if (next.delete(id)) next.add(row.id);
              return next;
            });
          }
        }
        return bulkSetMediaCategory({ ids: [...new Set(resolved)], categoryId });
      },
      onSuccess: (result) => {
        toast({
          title: "Categories updated",
          description: `${result.updated} ${result.updated === 1 ? "image" : "images"} updated.`,
        });
        setSelectedIds(new Set());
        setBulkCategoryId(FILTER_NONE);
        setEdits({});
      },
      onError: () => {
        toast({
          title: "Update failed",
          description: "Could not update categories. Please try again.",
          variant: "destructive",
        });
      },
      onSettled: () => {
        void qc.invalidateQueries({ queryKey: getListCmsMediaQueryKey() });
        void qc.invalidateQueries({ queryKey: getListLibraryAssetsQueryKey() });
      },
  });

  useEffect(() => {
    if (open) {
      initialFilterApplied.current = false;
      setPicked(selectedId ?? null);
      setSearch("");
      setDebouncedSearch("");
      setCategoryFilter(FILTER_ALL);
      setUploadCategoryId(FILTER_NONE);
      setSelectedIds(new Set());
      setBulkCategoryId(FILTER_NONE);
      setLightboxItem(null);
      setEdits({});
    }
  }, [open, selectedId]);

  useEffect(() => {
    if (!lightboxItem) return;
    setTitleDraft(lightboxItem.altText ?? "");
    setTagsDraft(lightboxItem.tags ?? []);
  }, [lightboxItem]);

  const updateMedia = useUpdateCmsMedia({
    mutation: {
      onSuccess: (row) => {
        setEdits((prev) => ({ ...prev, [row.id]: row }));
        setLightboxItem((cur) => (cur && cur.id === row.id ? { ...cur, ...row } : cur));
        toast({ title: "Saved", description: mediaDisplayName(row) });
        qc.invalidateQueries({ queryKey: getListCmsMediaQueryKey() });
        qc.invalidateQueries({ queryKey: getListLibraryAssetsQueryKey() });
      },
      onError: (e: Error) =>
        toast({ title: "Save failed", description: e.message, variant: "destructive" }),
    },
  });

  useEffect(() => {
    if (!open) return;
    if (categorySlug && categories.length > 0) {
      const match = categories.find((c) => c.slug === categorySlug);
      if (match) {
        setUploadCategoryId(match.id);
        if (!initialFilterApplied.current) {
          setCategoryFilter(match.id);
          initialFilterApplied.current = true;
        }
      }
    }
  }, [open, categorySlug, categories]);

  const allItems = useMemo(
    () => (data?.pages.flatMap(page => page.items) ?? []).map(toPickerMedia).map((m) => ({ ...m, ...edits[m.id] })),
    [data, edits],
  );
  const items = useMemo(() => {
    if (!kind) return allItems;
    return allItems.filter((m) => {
      const mime = m.mime ?? "";
      if (kind === "image") return isImageMime(mime);
      if (kind === "document") return isDocumentMime(mime);
      if (kind === "video") return isVideoMime(mime);
      return true;
    });
  }, [allItems, kind]);

  const uploadAcceptTypes =
    kind === "document"
      ? DOCUMENT_ACCEPT_TYPES
      : kind === "video"
        ? VIDEO_ACCEPT_TYPES
        : kind === "image"
          ? IMAGE_ACCEPT_TYPES
          : undefined;
  const uploadMaxBytes =
    kind === "document"
      ? DOCUMENT_MAX_BYTES
      : kind === "video"
        ? VIDEO_MAX_BYTES
        : kind === "image"
          ? IMAGE_MAX_BYTES
          : DEFAULT_MAX_BYTES;

  const toggleSelectId = (id: string, e: React.MouseEvent | React.ChangeEvent) => {
    e.stopPropagation();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleApplyBulk = () => {
    if (selectedIds.size === 0) return;
    bulkMutation.mutate({
        ids: [...selectedIds],
        categoryId: bulkCategoryId !== FILTER_NONE ? bulkCategoryId : null,
    });
  };

  const handleCopyUrl = (url: string) => {
    navigator.clipboard.writeText(url).then(() => {
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1500);
    });
  };

  const categoryLabelById = new Map(categories.map((c) => [c.id, c.label]));

  return (
    <>
      <Dialog open={open} onOpenChange={(o) => { if (!o && !selecting) onClose(); }}>
        <DialogContent className="max-w-5xl max-h-[88vh] flex flex-col">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>

          {/* Filter / upload bar */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[160px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search by title, file name or tag…"
                value={search}
                onChange={(e) => handleSearchChange(e.target.value)}
                className="pl-9"
                data-testid="input-media-search"
              />
            </div>
            {categories.length > 0 && (
              <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                <SelectTrigger className="w-44" data-testid="select-media-category">
                  <SelectValue placeholder="All categories" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={FILTER_ALL}>All categories</SelectItem>
                  <SelectItem value={FILTER_UNCATEGORIZED}>Uncategorized</SelectItem>
                  {categories.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <div className="flex items-center gap-2 ml-auto">
              {categories.length > 0 && (
                <>
                  <span className="text-xs text-muted-foreground whitespace-nowrap">Save to:</span>
                  <Select value={uploadCategoryId} onValueChange={setUploadCategoryId}>
                    <SelectTrigger className="w-36 h-10" data-testid="select-upload-category">
                      <SelectValue placeholder="No category" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={FILTER_NONE}>No category</SelectItem>
                      {categories.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </>
              )}
              <ObjectUploader
                maxNumberOfFiles={5}
                maxFileSize={uploadMaxBytes}
                allowedFileTypes={uploadAcceptTypes}
                buttonClassName="inline-flex items-center gap-2 h-10 px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90"
                onGetUploadParameters={async (file) => {
                  const { uploadURL } = await api.requestUploadUrl({
                    name: String(file.name ?? "file"),
                    size: Number(file.size ?? 0),
                    contentType: String(file.type ?? "application/octet-stream"),
                  });
                  const absURL = uploadURL.startsWith("/")
                    ? `${window.location.origin}${uploadURL}`
                    : uploadURL;
                  return { method: "PUT", url: absURL };
                }}
                onComplete={async (result) => {
                  for (const f of (result.successful ?? []) as unknown as Array<
                    Record<string, unknown>
                  >) {
                    const uploadURL = (f.uploadURL as string | undefined) ?? "";
                    if (!uploadURL) continue;
                    let pathOnly = "";
                    try {
                      pathOnly = new URL(uploadURL).pathname;
                    } catch {
                      pathOnly = uploadURL;
                    }
                    const match = pathOnly.match(/\/o\/(.+)$/);
                    const objectName = match ? decodeURIComponent(match[1]) : pathOnly;
                    const slashIdx = objectName.lastIndexOf("/");
                    const id = slashIdx >= 0 ? objectName.slice(slashIdx + 1) : objectName;
                    const storageKey = `/objects/uploads/${id}`;
                    const publicUrl = `/api/storage${storageKey}`;
                    const fileName = String(f.name ?? "");
                    const placeholderAlt = fileName.replace(/\.[^./\\]+$/, "").trim();
                    await register.mutateAsync({
                      data: {
                        storageKey,
                        publicUrl,
                        mime: String(f.type ?? "application/octet-stream"),
                        byteSize: Number(f.size ?? 0),
                        altText: placeholderAlt
                          ? `Image: ${placeholderAlt}`
                          : "Image: untitled",
                        originalName: fileName || undefined,
                        categoryId:
                          uploadCategoryId !== FILTER_NONE ? uploadCategoryId : undefined,
                      },
                    });
                  }
                }}
              >
                <Upload className="h-4 w-4" />
                <span>Upload</span>
              </ObjectUploader>
            </div>
          </div>

          {/* Item count */}
          {!isLoading && (
            <p className="text-xs text-muted-foreground -mt-1">
              {items.length} {items.length === 1 ? "item" : "items"}
              {debouncedSearch || resolvedCategoryId || isUncategorized
                ? " matching filter"
                : ""}
            </p>
          )}

          {/* Bulk action toolbar */}
          {selectedIds.size > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-sm">
              <Tag className="h-4 w-4 text-primary shrink-0" />
              <span className="font-medium text-primary">
                {selectedIds.size} selected
              </span>
              <span className="text-muted-foreground">— assign category:</span>
              <Select value={bulkCategoryId} onValueChange={setBulkCategoryId}>
                <SelectTrigger className="h-8 w-44" data-testid="select-bulk-category">
                  <SelectValue placeholder="No category" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={FILTER_NONE}>No category (clear)</SelectItem>
                  {categories.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                size="sm"
                onClick={handleApplyBulk}
                disabled={bulkMutation.isPending}
                data-testid="button-bulk-apply"
              >
                Apply to selected
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setSelectedIds(new Set())}
              >
                <X className="h-3 w-3 mr-1" />
                Clear
              </Button>
            </div>
          )}

          {/* Grid */}
          <div className="flex-1 overflow-y-auto -mx-6 px-6 mt-2">
            {isLoading ? (
              <div className="py-12 text-center text-muted-foreground">Loading…</div>
            ) : isError ? (
              <div className="py-12 text-center" role="alert">
                <p>Could not load the asset library.</p>
                <Button variant="outline" onClick={() => void refetch()}>Retry</Button>
              </div>
            ) : items.length === 0 ? (
              <div className="py-12 text-center text-muted-foreground">
                {debouncedSearch
                  ? `No results for "${debouncedSearch}". Try a different term.`
                  : isUncategorized
                    ? "No uncategorized images."
                    : "No media yet. Upload to get started."}
              </div>
            ) : (
              <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2 py-2">
                {items.map((m) => {
                  const isPicked = picked === m.id;
                  const isSelected = selectedIds.has(m.id);
                  const isImage = (m.mime ?? "").startsWith("image/");
                  const inSelectionMode = selectedIds.size > 0;
                  const name = mediaDisplayName(m);
                  const tags = m.tags ?? [];
                  const needsTitle = isImage && isPlaceholderTitle(m);
                  const hoverText = [
                    name,
                    m.originalName && m.originalName !== name ? `File: ${m.originalName}` : null,
                    tags.length ? `Tags: ${tags.join(", ")}` : null,
                    needsTitle ? "Needs a title" : null,
                  ].filter(Boolean).join("\n");
                  return (
                    <div key={m.id} className="relative group min-w-0" title={hoverText}>
                      <button
                        type="button"
                        onClick={() => setLightboxItem(m)}
                        className={`relative w-full aspect-square rounded-md overflow-hidden border-2 transition-all ${
                          isPicked
                            ? "border-primary"
                            : isSelected
                              ? "border-primary/60 ring-2 ring-primary/30"
                              : "border-border"
                        } hover:border-primary/50 hover-elevate`}
                        data-testid={`media-item-${m.id}`}
                      >
                        {isImage ? (
                          <MediaImageThumb src={previewUrl(m, 200)} name={name} />
                        ) : (
                          <MediaFileThumb name={name} mime={m.mime} originalName={m.originalName} />
                        )}
                        {isPicked && !isSelected && (
                          <div className="absolute top-1 right-1 bg-primary text-primary-foreground rounded-full p-0.5">
                            <Check className="h-2.5 w-2.5" />
                          </div>
                        )}
                        {needsTitle && (
                          <span
                            className="absolute bottom-1 left-1 inline-flex items-center gap-0.5 rounded bg-amber-500/90 px-1 text-[9px] font-medium text-black"
                            data-testid={`media-needs-title-${m.id}`}
                          >
                            <AlertTriangle className="h-2.5 w-2.5" />
                            Needs a title
                          </span>
                        )}
                      </button>
                      <div
                        className="mt-0.5 truncate text-[11px] leading-tight"
                        data-testid={`media-caption-${m.id}`}
                      >
                        {name}
                      </div>
                      {tags.length > 0 && (
                        <div className="truncate text-[10px] leading-tight text-muted-foreground">
                          {tags.map((t) => `#${t}`).join(" ")}
                        </div>
                      )}

                      {/* Checkbox for bulk selection */}
                      <label
                        className={`absolute top-1 left-1 flex items-center justify-center w-5 h-5 rounded cursor-pointer transition-opacity ${
                          inSelectionMode || isSelected
                            ? "opacity-100"
                            : "opacity-0 group-hover:opacity-100"
                        }`}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          checked={isSelected}
                          disabled={bulkMutation.isPending}
                          onChange={(e) => toggleSelectId(m.id, e)}
                          className="w-3.5 h-3.5 accent-primary cursor-pointer"
                          data-testid={`checkbox-media-${m.id}`}
                        />
                      </label>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          {hasNextPage && (
            <Button variant="outline" disabled={isFetchingNextPage} onClick={() => void fetchNextPage()}>
              {isFetchingNextPage ? "Loading…" : "Load more files"}
            </Button>
          )}

          <DialogFooter>
            <Button
              variant="outline"
              onClick={onClose}
              disabled={selecting}
              data-testid="button-media-cancel"
            >
              Cancel
            </Button>
            <Button
              onClick={() => {
                const found = items.find((m) => m.id === picked);
                if (found) void selectItem(found);
              }}
              disabled={picked == null || selecting}
              data-testid="button-media-select"
            >
              {selecting ? "Selecting…" : "Select"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Lightbox */}
      {lightboxItem && (
        <Dialog
          open={!!lightboxItem}
          onOpenChange={(o) => {
            if (!o && !selecting) setLightboxItem(null);
          }}
        >
          <DialogContent className="max-w-3xl max-h-[90vh] flex flex-col">
            <DialogHeader>
              <DialogTitle className="truncate text-sm font-medium" title={mediaDisplayName(lightboxItem)}>
                {mediaDisplayName(lightboxItem)}
              </DialogTitle>
            </DialogHeader>

            {/* Full image */}
            {(lightboxItem.mime ?? "").startsWith("image/") && (
              <div className="flex-1 overflow-hidden rounded-md bg-muted/40 flex items-center justify-center min-h-0">
                <img
                  src={previewUrl(lightboxItem)}
                  alt={lightboxItem.altText ?? ""}
                  className="max-w-full max-h-[50vh] object-contain"
                />
              </div>
            )}
            {!(lightboxItem.mime ?? "").startsWith("image/") && (
              <div className="h-40 overflow-hidden rounded-md">
                <MediaFileThumb
                  name={mediaDisplayName(lightboxItem)}
                  mime={lightboxItem.mime}
                  originalName={lightboxItem.originalName}
                />
              </div>
            )}

            {/* Title + tags editing */}
            <div className="space-y-2 rounded-md border border-border p-3">
              <div className="flex items-center gap-2">
                <label
                  htmlFor="media-lightbox-title"
                  className="text-xs font-medium text-muted-foreground whitespace-nowrap w-12"
                >
                  Title
                </label>
                <Input
                  id="media-lightbox-title"
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  placeholder="Describe the image (also used as alt text)"
                  className="h-8 text-sm"
                  data-testid="input-lightbox-title"
                  disabled={savingLegacy || updateMedia.isPending}
                />
                {(lightboxItem.mime ?? "").startsWith("image/") &&
                  isPlaceholderTitle({ altText: titleDraft, originalName: lightboxItem.originalName }) && (
                    <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-amber-500">
                      <AlertTriangle className="h-3 w-3" /> Needs a title
                    </span>
                  )}
              </div>
              <div className="flex items-start gap-2">
                <span className="text-xs font-medium text-muted-foreground w-12 pt-1.5">Tags</span>
                <div className="flex-1">
                  <MediaTagEditor
                    tags={tagsDraft}
                    disabled={savingLegacy || updateMedia.isPending}
                    onChange={setTagsDraft}
                    testIdPrefix="lightbox-tag"
                  />
                </div>
              </div>
              {(() => {
                const titleChanged = titleDraft.trim() !== (lightboxItem.altText ?? "");
                const tagsChanged =
                  tagsDraft.join("\u0000") !== (lightboxItem.tags ?? []).join("\u0000");
                const dirty = titleChanged || tagsChanged;
                return (
                  <div className="flex items-start justify-between gap-2">
                    {lightboxItem.librarySource === "media" && (lightboxItem.mime ?? "").startsWith("image/") ? (
                      <SuggestTitleTagsButton
                        mediaId={lightboxItem.id}
                        disabled={updateMedia.isPending}
                        onSuggestion={({ title, tags }, id) => {
                          if (lightboxIdRef.current !== id) return;
                          setTitleDraft(title);
                          if (tags.length) setTagsDraft(tags);
                        }}
                      />
                    ) : (
                      <span />
                    )}
                    <Button
                      size="sm"
                      disabled={!dirty || !titleDraft.trim() || updateMedia.isPending || savingLegacy}
                      onClick={async () => {
                        if (lightboxItem.librarySource === "asset") {
                          setSavingLegacy(true);
                          try {
                            const reference = await selectLegacyLibraryAsset(Number(lightboxItem.libraryId));
                            const row = await updateMedia.mutateAsync({
                              id: reference.id,
                              data: {
                                ...(titleChanged ? { altText: titleDraft.trim() } : {}),
                                ...(tagsChanged ? { tags: tagsDraft } : {}),
                              },
                            });
                            setLightboxItem(cur => cur?.id === lightboxItem.id
                              ? { ...cur, ...row, librarySource: "media", libraryId: row.id } : cur);
                            setSelectedIds(previous => {
                              const next = new Set(previous);
                              if (next.delete(lightboxItem.id)) next.add(row.id);
                              return next;
                            });
                            setPicked(previous => previous === lightboxItem.id ? row.id : previous);
                          } catch (error) {
                            toast({ title: "Save failed", description: error instanceof Error ? error.message : "Try again.", variant: "destructive" });
                          } finally {
                            setSavingLegacy(false);
                            void qc.invalidateQueries({ queryKey: getListLibraryAssetsQueryKey() });
                            void qc.invalidateQueries({ queryKey: getListCmsMediaQueryKey() });
                          }
                          return;
                        }
                        updateMedia.mutate({
                          id: lightboxItem.id,
                          data: {
                            ...(titleChanged ? { altText: titleDraft.trim() } : {}),
                            ...(tagsChanged ? { tags: tagsDraft } : {}),
                          },
                        });
                      }}
                      data-testid="button-lightbox-save"
                    >
                      {updateMedia.isPending && <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />}
                      Save changes
                    </Button>
                  </div>
                );
              })()}
            </div>

            {/* Metadata */}
            <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm mt-1">
              {lightboxItem.originalName && (
                <>
                  <span className="text-muted-foreground font-medium whitespace-nowrap">File name</span>
                  <span className="break-words">{lightboxItem.originalName}</span>
                </>
              )}
              {(lightboxItem.width || lightboxItem.height) && (
                <>
                  <span className="text-muted-foreground font-medium">Dimensions</span>
                  <span>
                    {lightboxItem.width ?? "?"}×{lightboxItem.height ?? "?"} px
                  </span>
                </>
              )}
              {lightboxItem.byteSize && (
                <>
                  <span className="text-muted-foreground font-medium">Size</span>
                  <span>{(lightboxItem.byteSize / 1024).toFixed(0)} KB</span>
                </>
              )}
              {lightboxItem.categoryId && (
                <>
                  <span className="text-muted-foreground font-medium">Category</span>
                  <span>
                    {categoryLabelById.get(lightboxItem.categoryId) ?? lightboxItem.categoryId}
                  </span>
                </>
              )}
              <>
                <span className="text-muted-foreground font-medium">URL</span>
                <div className="flex items-center gap-2 min-w-0">
                  <code className="flex-1 truncate text-xs bg-muted px-2 py-1 rounded font-mono">
                    {absoluteMediaUrl(lightboxItem)}
                  </code>
                  <Button
                    size="sm"
                    variant="outline"
                    className="shrink-0 h-7 gap-1.5"
                    onClick={() => handleCopyUrl(absoluteMediaUrl(lightboxItem))}
                    data-testid="button-lightbox-copy-url"
                  >
                    {copiedUrl ? (
                      <Check className="h-3 w-3 text-green-600" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    {copiedUrl ? "Copied!" : "Copy"}
                  </Button>
                </div>
              </>
            </div>

            {!!access?.isEditorOrAbove && lightboxItem.storageKey.startsWith("/objects/") && (
              <div className="space-y-1">
                <ReplaceAssetFile
                  key={lightboxItem.id}
                  item={{ ...lightboxItem, id: lightboxItem.libraryId, source: lightboxItem.librarySource, uploadedAt: lightboxItem.createdAt }}
                  disabled={updateMedia.isPending || savingLegacy ||
                    titleDraft.trim() !== (lightboxItem.altText ?? "") ||
                    tagsDraft.join("\u0000") !== (lightboxItem.tags ?? []).join("\u0000")}
                  onReplaced={async () => {
                    const id = lightboxItem.id;
                    setLightboxItem(null);
                    setPreviewRevisions((previous) => ({ ...previous, [id]: Date.now() }));
                    setEdits((previous) => {
                      const next = { ...previous };
                      delete next[id];
                      return next;
                    });
                    await Promise.all([
                      qc.invalidateQueries({ queryKey: getListCmsMediaQueryKey() }),
                      qc.invalidateQueries({ queryKey: getListLibraryAssetsQueryKey() }),
                    ]);
                  }}
                />
                {(titleDraft.trim() !== (lightboxItem.altText ?? "") ||
                  tagsDraft.join("\u0000") !== (lightboxItem.tags ?? []).join("\u0000")) && (
                  <p className="text-xs text-muted-foreground">Save your title and tag edits before replacing the file.</p>
                )}
              </div>
            )}

            <DialogFooter className="mt-2">
              <Button
                variant="outline"
                disabled={selecting}
                onClick={() => setLightboxItem(null)}
              >
                Close
              </Button>
              <Button
                onClick={() => void selectItem(lightboxItem)}
                disabled={selecting || savingLegacy || updateMedia.isPending}
                data-testid="button-lightbox-select"
              >
                {selecting ? "Selecting…" : (lightboxItem.mime ?? "").startsWith("image/") ? "Use this image" : "Use this file"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

export async function uploadAndRegisterImage(): Promise<string | null> {
  return new Promise<string | null>((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(null);
        return;
      }
      try {
        const { uploadURL } = await api.requestUploadUrl({
          name: file.name,
          size: file.size,
          contentType: file.type || "application/octet-stream",
        });
        const absUploadURL = uploadURL.startsWith("/")
          ? `${window.location.origin}${uploadURL}`
          : uploadURL;
        const putRes = await fetch(absUploadURL, {
          method: "PUT",
          credentials: "same-origin",
          headers: { "Content-Type": file.type || "application/octet-stream" },
          body: file,
        });
        if (!putRes.ok) {
          resolve(null);
          return;
        }
        const pathOnly = new URL(absUploadURL).pathname;
        const match = pathOnly.match(/\/o\/(.+)$/);
        const objectName = match ? decodeURIComponent(match[1]) : pathOnly;
        const slashIdx = objectName.lastIndexOf("/");
        const id = slashIdx >= 0 ? objectName.slice(slashIdx + 1) : objectName;
        const storageKey = `/objects/uploads/${id}`;
        const publicUrl = `/api/storage${storageKey}`;
        const apiBase = (import.meta.env.BASE_URL || "/").replace(/\/$/, "");
        const res = await fetch(`${apiBase}/api/cms/media`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            storageKey,
            publicUrl,
            mime: file.type || "application/octet-stream",
            byteSize: file.size,
            altText: `Image: ${file.name.replace(/\.[^./\\]+$/, "").trim() || "untitled"}`,
            originalName: file.name,
          }),
        });
        if (!res.ok) {
          resolve(null);
          return;
        }
        const m = (await res.json()) as { storageKey: string; publicUrl: string };
        resolve(mediaUrl(m));
      } catch {
        resolve(null);
      }
    };
    input.click();
  });
}
