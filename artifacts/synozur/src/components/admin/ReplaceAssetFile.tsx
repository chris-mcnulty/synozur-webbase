import { useRef, useState } from "react";
import { Loader2, Upload } from "lucide-react";
import type { LibraryAssetItem } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { formatBytes } from "@/lib/asset-kind";
import { mediaDisplayName } from "@/lib/media-labels";

const BASE_PATH = (import.meta.env.BASE_URL || "/").replace(/\/$/, "");

export function ReplaceAssetFile({ item, disabled, onReplaced }: {
  item: LibraryAssetItem;
  disabled?: boolean;
  onReplaced: () => Promise<void>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();
  const isPdf = item.mime === "application/pdf" || /\.pdf$/i.test(item.originalName ?? "");
  const type = (selected: File) => selected.type || (/\.pdf$/i.test(selected.name) ? "application/pdf" : "application/octet-stream");

  async function replace() {
    if (!file || busy) return;
    setBusy(true);
    try {
      const response = await fetch(`${BASE_PATH}/api/cms/library-assets/${item.source}/${encodeURIComponent(item.id)}/file`, {
        method: "PUT", credentials: "include",
        headers: {
          "Content-Type": "application/octet-stream",
          "X-File-Name": encodeURIComponent(file.name),
          "X-File-Type": type(file),
        },
        body: file,
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw new Error(result?.error || (response.status === 413 ? "File exceeds the 50 MB limit." : "Replacement failed."));
      }
      setFile(null);
      toast({ title: "File replaced", description: "The existing URL and all asset references have been preserved." });
      await onReplaced();
    } catch (err) {
      toast({ title: "Could not replace file", description: err instanceof Error ? err.message : "Try again.", variant: "destructive" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <input
        ref={input} type="file" className="hidden" aria-label="Choose replacement file"
        accept={isPdf ? "application/pdf,.pdf" : item.mime || undefined}
        onChange={(event) => {
          const next = event.target.files?.[0];
          event.target.value = "";
          if (!next) return;
          if (!next.size || next.size > 50 * 1024 * 1024) {
            toast({ title: "Choose a non-empty file up to 50 MB", variant: "destructive" });
            return;
          }
          if (isPdf && (!/\.pdf$/i.test(next.name) || !["application/pdf", "application/octet-stream"].includes(type(next)))) {
            toast({ title: "Choose another PDF", description: "PDF assets can only be replaced with PDFs.", variant: "destructive" });
            return;
          }
          setFile(next);
        }}
      />
      <Button type="button" variant="outline" size="sm" disabled={disabled || busy} onClick={() => input.current?.click()} data-testid="button-replace-asset-file">
        <Upload className="mr-1.5 h-3.5 w-3.5" /> Replace file
      </Button>
      <Dialog open={Boolean(file)} onOpenChange={(open) => { if (!open && !busy) setFile(null); }}>
        <DialogContent
          onEscapeKeyDown={(event) => { if (busy) event.preventDefault(); }}
          onPointerDownOutside={(event) => { if (busy) event.preventDefault(); }}
        >
          <DialogHeader>
            <DialogTitle>Replace this file everywhere?</DialogTitle>
            <DialogDescription>
              All pages and download links using this asset will serve the replacement.
              Its URL, title, tags and category will stay the same. There is no undo action here.
            </DialogDescription>
          </DialogHeader>
          <dl className="space-y-3 text-sm">
            <div><dt className="font-medium">Existing asset</dt><dd className="break-all text-muted-foreground">{mediaDisplayName(item)} — {item.originalName}{item.byteSize != null ? ` (${formatBytes(item.byteSize)})` : ""}</dd></div>
            <div><dt className="font-medium">Replacement file</dt><dd className="break-all text-muted-foreground">{file?.name} ({formatBytes(file?.size ?? 0)})</dd></div>
          </dl>
          <p className="text-xs text-muted-foreground">Keep this window open until the upload finishes. Files already downloaded or cached by external services cannot be recalled.</p>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={() => setFile(null)}>Cancel</Button>
            <Button type="button" disabled={busy} onClick={replace} data-testid="button-confirm-replace-file">
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {busy ? "Replacing…" : "Replace file everywhere"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
