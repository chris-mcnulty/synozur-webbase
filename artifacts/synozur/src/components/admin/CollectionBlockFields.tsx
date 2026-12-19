import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Image as ImageIcon,
  Link2,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { MediaPickerModal, mediaUrl } from "@/components/admin/MediaPickerModal";
import type { MediaItem } from "@workspace/api-client-react";
import {
  topicCollectionsApi,
  type CollectionBlock,
  type CollectionItem,
  type CollectionLayout,
  type LinkedCollectionItemKind,
  type ResolvedCollectionItem,
} from "@/lib/api-landing-pages";

// Admin editor for a "Topic collection" landing-page block: section copy,
// layout, and a manually ordered list of library items / outside links.

const KIND_OPTIONS: { value: LinkedCollectionItemKind | "all"; label: string }[] = [
  { value: "all", label: "All types" },
  { value: "white_paper", label: "White papers & eBooks" },
  { value: "post", label: "Insights" },
  { value: "polaris_episode", label: "Podcast episodes" },
  { value: "video", label: "Videos" },
  { value: "case_study", label: "Case studies" },
  { value: "application", label: "Applications" },
  { value: "model", label: "Models" },
  { value: "collateral", label: "Events, workshops & other library items" },
];

const LAYOUT_OPTIONS: { value: CollectionLayout; label: string }[] = [
  { value: "cards", label: "Cards" },
  { value: "gallery", label: "Gallery" },
  { value: "list", label: "List" },
];

function sameRef(a: CollectionItem, kind: string, refId: string) {
  return a.kind === kind && a.refId === refId;
}

export function CollectionBlockFields({
  block,
  disabled,
  onChange,
}: {
  block: CollectionBlock;
  disabled: boolean;
  onChange: (next: CollectionBlock) => void;
}) {
  const insightsOnly = block.variant === "insights";
  const [pickerOpen, setPickerOpen] = useState(false);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [imagePickerFor, setImagePickerFor] = useState<number | null>(null);

  // Resolve the current items so editors see thumbnails, titles, and
  // whether each one is live. Keyed on refs + overrides so edits refresh.
  const resolveKey = useMemo(() => JSON.stringify(block.items), [block.items]);
  const resolvedQ = useQuery({
    queryKey: ["topic-collection-resolve", resolveKey],
    queryFn: () => topicCollectionsApi.resolve(block.items),
    enabled: block.items.length > 0,
    placeholderData: (prev) => prev,
  });
  const resolved: (ResolvedCollectionItem | undefined)[] =
    resolvedQ.data?.items.length === block.items.length ? resolvedQ.data.items : [];

  const setItems = (items: CollectionItem[]) => onChange({ ...block, items });
  const updateItem = (i: number, patch: Partial<CollectionItem>) =>
    setItems(block.items.map((it, idx) => (idx === i ? { ...it, ...patch } : it)));
  const moveItem = (i: number, dir: -1 | 1) => {
    const t = i + dir;
    if (t < 0 || t >= block.items.length) return;
    const next = [...block.items];
    [next[i], next[t]] = [next[t], next[i]];
    setItems(next);
    if (expanded === i) setExpanded(t);
  };
  const removeItem = (i: number) => {
    setItems(block.items.filter((_, idx) => idx !== i));
    setExpanded(null);
  };

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
        <div className="space-y-1">
          <Label className="text-xs uppercase tracking-wide text-muted-foreground">
            Section heading
          </Label>
          <Input
            value={block.heading ?? ""}
            onChange={(e) => onChange({ ...block, heading: e.target.value })}
            placeholder={insightsOnly ? "e.g. Insights" : "e.g. White papers"}
            disabled={disabled}
            data-testid="input-collection-heading"
          />
        </div>
        <div className="space-y-1">
          <Label className="text-xs uppercase tracking-wide text-muted-foreground">
            Layout
          </Label>
          <Select
            value={block.layout}
            onValueChange={(v) => onChange({ ...block, layout: v as CollectionLayout })}
            disabled={disabled}
          >
            <SelectTrigger data-testid="select-collection-layout">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {LAYOUT_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="space-y-1">
        <Label className="text-xs uppercase tracking-wide text-muted-foreground">
          Section intro (optional)
        </Label>
        <Textarea
          rows={2}
          value={block.intro ?? ""}
          onChange={(e) => onChange({ ...block, intro: e.target.value })}
          disabled={disabled}
        />
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label className="text-xs uppercase tracking-wide text-muted-foreground">
            Items ({block.items.length})
          </Label>
          <p className="text-[11px] text-muted-foreground">
            Shown in this order. Unpublished items stay hidden until published.
          </p>
        </div>
        {block.items.length === 0 && (
          <p className="rounded-md border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
            {insightsOnly ? "No posts yet. Add hand-picked Insights posts." : "No items yet. Add from the library or link to outside content."}
          </p>
        )}
        <ul className="space-y-2">
          {block.items.map((item, i) => {
            const r = resolved[i];
            const isOpen = expanded === i;
            const thumb = r?.imageUrl || item.imageUrl || "";
            const title =
              r?.title || item.title || (item.kind === "external" ? "New outside link" : "Loading…");
            return (
              <li
                key={`${i}-${item.kind}-${item.refId ?? ""}`}
                className="rounded-md border border-border bg-background/60"
                data-testid={`collection-item-${i}`}
              >
                <div className="flex items-center gap-3 p-2">
                  <button
                    type="button"
                    className="text-muted-foreground"
                    onClick={() => setExpanded(isOpen ? null : i)}
                    aria-label={isOpen ? "Collapse item" : "Edit item details"}
                  >
                    {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                  </button>
                  <div className="h-10 w-14 shrink-0 overflow-hidden rounded bg-muted">
                    {thumb ? (
                      <img src={mediaUrl(thumb, { width: 160 })} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-muted-foreground">
                        {item.kind === "external" ? <Link2 className="h-4 w-4" /> : <ImageIcon className="h-4 w-4" />}
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{title}</p>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                      <span>{r?.typeLabel ?? (item.kind === "external" ? "Outside link" : "")}</span>
                      {r?.missing && (
                        <Badge variant="destructive" className="h-4 px-1.5 text-[10px]">
                          Source removed
                        </Badge>
                      )}
                      {r && !r.missing && r.visible === false && (
                        <Badge
                          variant="outline"
                          className="h-4 border-amber-500/50 px-1.5 text-[10px] text-amber-600 dark:text-amber-400"
                        >
                          Hidden until published
                        </Badge>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center">
                    <Button type="button" variant="ghost" size="icon" className="h-8 w-8" onClick={() => moveItem(i, -1)} disabled={disabled || i === 0} aria-label="Move item up">
                      <ArrowUp className="h-3.5 w-3.5" />
                    </Button>
                    <Button type="button" variant="ghost" size="icon" className="h-8 w-8" onClick={() => moveItem(i, 1)} disabled={disabled || i === block.items.length - 1} aria-label="Move item down">
                      <ArrowDown className="h-3.5 w-3.5" />
                    </Button>
                    <Button type="button" variant="ghost" size="icon" className="h-8 w-8" onClick={() => removeItem(i)} disabled={disabled} aria-label="Remove item">
                      <Trash2 className="h-3.5 w-3.5 text-destructive" />
                    </Button>
                  </div>
                </div>
                {isOpen && (
                  <div className="space-y-2 border-t border-border p-3">
                    {item.kind !== "external" && (
                      <p className="text-[11px] text-muted-foreground">
                        Leave fields blank to use the item's own title, description, and thumbnail.
                        {r?.url && (
                          <>
                            {" "}Links to <span className="font-mono">{r.url}</span>.
                          </>
                        )}
                      </p>
                    )}
                    {item.kind === "external" && (
                      <div className="space-y-1">
                        <Label className="text-xs">URL</Label>
                        <Input
                          value={item.url ?? ""}
                          onChange={(e) => updateItem(i, { url: e.target.value })}
                          placeholder="https://…"
                          disabled={disabled}
                          data-testid={`input-collection-item-url-${i}`}
                        />
                      </div>
                    )}
                    <div className="grid gap-2 sm:grid-cols-[2fr_1fr]">
                      <div className="space-y-1">
                        <Label className="text-xs">Title{item.kind !== "external" && " override"}</Label>
                        <Input
                          value={item.title ?? ""}
                          onChange={(e) => updateItem(i, { title: e.target.value })}
                          placeholder={item.kind === "external" ? "" : r?.title}
                          disabled={disabled}
                          data-testid={`input-collection-item-title-${i}`}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Label</Label>
                        <Input
                          value={item.label ?? ""}
                          onChange={(e) => updateItem(i, { label: e.target.value })}
                          placeholder={r?.typeLabel ?? "e.g. Podcast"}
                          disabled={disabled}
                        />
                      </div>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Description{item.kind !== "external" && " override"}</Label>
                      <Textarea
                        rows={2}
                        value={item.description ?? ""}
                        onChange={(e) => updateItem(i, { description: e.target.value })}
                        placeholder={item.kind === "external" ? "" : r?.description}
                        disabled={disabled}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Thumbnail{item.kind !== "external" && " override"}</Label>
                      <div className="flex items-center gap-2">
                        <Input
                          value={item.imageUrl ?? ""}
                          onChange={(e) => updateItem(i, { imageUrl: e.target.value })}
                          placeholder="https://…"
                          disabled={disabled}
                          className="flex-1 font-mono text-xs"
                        />
                        <Button type="button" variant="outline" size="sm" onClick={() => setImagePickerFor(i)} disabled={disabled}>
                          <ImageIcon className="mr-1.5 h-4 w-4" /> Pick
                        </Button>
                      </div>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setPickerOpen(true)} disabled={disabled} data-testid="button-collection-add-library">
            <Plus className="mr-1 h-3 w-3" /> {insightsOnly ? "Add Insights posts" : "Add from library"}
          </Button>
          {!insightsOnly && <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setItems([...block.items, { kind: "external", title: "", url: "" }]);
              setExpanded(block.items.length);
            }}
            disabled={disabled}
            data-testid="button-collection-add-external"
          >
            <ExternalLink className="mr-1 h-3 w-3" /> Add outside link
          </Button>}
        </div>
      </div>

      <div className="space-y-3 rounded-md border border-border p-3">
        <Label className="flex items-center gap-2">
          <Switch
            checked={block.viewAll?.enabled ?? false}
            onCheckedChange={(enabled) => onChange({
              ...block,
              viewAll: {
                label: insightsOnly ? "View all Insights" : "View all",
                url: insightsOnly ? "/insights" : "/library",
                ...block.viewAll,
                enabled,
              },
            })}
            disabled={disabled}
            data-testid="switch-collection-view-all"
          />
          {insightsOnly ? "Show link to all Insights" : "Show view all link"}
        </Label>
        {block.viewAll?.enabled && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Label className="space-y-1">
              <span>Link label</span>
              <Input
                value={block.viewAll.label ?? ""}
                placeholder={insightsOnly ? "View all Insights" : "View all"}
                onChange={(e) => onChange({ ...block, viewAll: { ...block.viewAll!, label: e.target.value } })}
                disabled={disabled}
                maxLength={120}
                data-testid="input-collection-view-all-label"
              />
            </Label>
            <Label className="space-y-1">
              <span>Custom URL (optional)</span>
              <Input
                value={block.viewAll.url ?? ""}
                placeholder={insightsOnly ? "/insights" : "/library"}
                onChange={(e) => onChange({ ...block, viewAll: { ...block.viewAll!, url: e.target.value } })}
                disabled={disabled}
                data-testid="input-collection-view-all-url"
              />
            </Label>
          </div>
        )}
      </div>

      <LibraryPickerDialog
        open={pickerOpen}
        insightsOnly={insightsOnly}
        onClose={() => setPickerOpen(false)}
        isSelected={(kind, id) => block.items.some((it) => sameRef(it, kind, id))}
        onToggle={(kind, id) => {
          if (block.items.some((it) => sameRef(it, kind, id))) {
            setItems(block.items.filter((it) => !sameRef(it, kind, id)));
          } else {
            setItems([...block.items, { kind, refId: id }]);
          }
        }}
      />
      <MediaPickerModal
        open={imagePickerFor !== null}
        onClose={() => setImagePickerFor(null)}
        onSelect={(m: MediaItem) => {
          if (imagePickerFor !== null) updateItem(imagePickerFor, { imageUrl: mediaUrl(m) });
          setImagePickerFor(null);
        }}
        title="Pick thumbnail"
        kind="image"
      />
    </div>
  );
}

function LibraryPickerDialog({
  open,
  insightsOnly,
  onClose,
  isSelected,
  onToggle,
}: {
  open: boolean;
  insightsOnly: boolean;
  onClose: () => void;
  isSelected: (kind: LinkedCollectionItemKind, id: string) => boolean;
  onToggle: (kind: LinkedCollectionItemKind, id: string) => void;
}) {
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<LinkedCollectionItemKind | "all">("all");
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);

  const searchKind = insightsOnly ? "post" : kind;
  const searchQ = useQuery({
    queryKey: ["topic-collection-search", debounced, searchKind],
    queryFn: () => topicCollectionsApi.search(debounced, searchKind),
    enabled: open,
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{insightsOnly ? "Add Insights posts" : "Add from library"}</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search by title…"
              className="pl-8"
              data-testid="input-collection-search"
            />
          </div>
          {!insightsOnly && <Select value={kind} onValueChange={(v) => setKind(v as LinkedCollectionItemKind | "all")}>
            <SelectTrigger className="sm:w-64" data-testid="select-collection-kind">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {KIND_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>}
        </div>
        <div className="max-h-[55vh] space-y-1 overflow-y-auto pr-1">
          {searchQ.isLoading && <p className="p-4 text-sm text-muted-foreground">Searching…</p>}
          {searchQ.error && (
            <p className="p-4 text-sm text-destructive">
              Couldn't load library items: {(searchQ.error as Error).message}
            </p>
          )}
          {searchQ.data?.items.length === 0 && (
            <p className="p-4 text-sm text-muted-foreground">No matching items.</p>
          )}
          {searchQ.data?.items.map((s) => {
            const selected = isSelected(s.kind, s.id);
            return (
              <button
                key={`${s.kind}:${s.id}`}
                type="button"
                onClick={() => onToggle(s.kind, s.id)}
                className={
                  "flex w-full items-center gap-3 rounded-md border p-2 text-left transition-colors " +
                  (selected ? "border-primary bg-primary/10" : "border-transparent hover:bg-muted")
                }
                data-testid={`picker-item-${s.kind}-${s.id}`}
              >
                <input type="checkbox" readOnly checked={selected} className="h-4 w-4 accent-primary" tabIndex={-1} />
                <div className="h-10 w-14 shrink-0 overflow-hidden rounded bg-muted">
                  {s.imageUrl && <img src={mediaUrl(s.imageUrl, { width: 160 })} alt="" className="h-full w-full object-cover" />}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{s.title}</p>
                  <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    {s.typeLabel}
                    {!s.visible && (
                      <span className="text-amber-600 dark:text-amber-400">· not published ({s.status})</span>
                    )}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
        <div className="flex justify-end">
          <Button type="button" onClick={onClose}>
            Done
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
