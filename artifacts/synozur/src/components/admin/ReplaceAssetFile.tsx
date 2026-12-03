import { useEffect, useRef, useState } from "react";
import { Loader2, Upload } from "lucide-react";
import { getGetLibraryAssetUsageQueryKey, useGetLibraryAssetUsage, type LibraryAssetItem } from "@workspace/api-client-react";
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
  const usage = useGetLibraryAssetUsage(item.source, item.id, {
    query: { queryKey: getGetLibraryAssetUsageQueryKey(item.source, item.id), enabled: Boolean(file), staleTime: 0, gcTime: 0, retry: false, refetchOnMount: "always" },
  });
  useEffect(() => { setFile(null); }, [item.source, item.id]);
  const usageReady = Boolean(usage.data) && !usage.isFetching && !usage.isError;
  const { toast } = useToast();
  const isPdf = item.mime === "application/pdf" || /\.pdf$/i.test(item.originalName ?? "");
  const type = (selected: File) => selected.type || (/\.pdf$/i.test(selected.name) ? "application/pdf" : "application/octet-stream");

  async function replace() {
    if (!file || busy || !usageReady) return;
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
        <DialogContent className="max-h-[90dvh] overflow-y-auto"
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
          <section aria-label="Affected content" aria-live="polite" className="space-y-2 text-sm">
            <h3 className="font-medium">Affected pages and resources</h3>
            {usage.isFetching || usage.isPending ? (
              <p role="status" className="flex items-center gap-2 text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Checking where this file is used…
              </p>
            ) : usage.isError ? (
              <div role="alert" className="space-y-2">
                <p className="text-destructive">Could not load affected content. Retry before replacing this file.</p>
                <Button type="button" variant="outline" size="sm" onClick={() => void usage.refetch()}>Retry usage lookup</Button>
              </div>
            ) : usage.data ? (
              <>
                <p className="text-muted-foreground">
                  {usage.data.total === 0
                    ? "No references found in current stored site content. Direct links shared elsewhere will still serve the replacement."
                    : `${usage.data.total} page or resource record${usage.data.total === 1 ? "" : "s"} reference this file. Repeated uses within each record are grouped below.`}
                </p>
                {usage.data.items.length > 0 && (
                  <ul className="max-h-56 space-y-3 overflow-y-auto rounded-md border p-3" data-testid="asset-usage-list">
                    {usage.data.items.map((entry) => (
                      <li key={`${entry.kind}:${entry.id}`} className="break-words">
                        <div className="font-medium">
                          {entry.path ? <a className="underline" href={`${BASE_PATH}${entry.path}`} target="_blank" rel="noopener noreferrer">{entry.title}</a> : entry.title}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {entry.kind}{entry.status ? ` · ${entry.status}` : ""}{entry.path ? ` · ${entry.path}` : ""}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          Used in: {entry.fields.map((field) => field.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ")).join(", ")}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                {usage.data.warnings.map((warning) => <p key={warning} className="text-xs text-muted-foreground">{warning}</p>)}
              </>
            ) : null}
          </section>
          <p className="text-xs text-muted-foreground">Keep this window open until the upload finishes. Files already downloaded or cached by external services cannot be recalled.</p>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={() => setFile(null)}>Cancel</Button>
            <Button type="button" disabled={busy || !usageReady} onClick={replace} data-testid="button-confirm-replace-file">
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {busy ? "Replacing…" : "Replace file everywhere"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
