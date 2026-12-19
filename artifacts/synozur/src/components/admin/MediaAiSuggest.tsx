// AI-suggested image titles & tags. The server picks the provider (Microsoft
// Foundry, or the owner-approved Replit Anthropic integration until Foundry is
// connected) and reports it; the UI always names the provider in use.
// - <SuggestTitleTagsButton>: fills a title/tags form with a suggestion; the
//   editor reviews and saves it themselves.
// - <BulkAiTitlesDialog>: admin-only run over every image still on a
//   placeholder title, in small batches so progress is visible.
// Both are disabled with an explanation when no provider is configured.
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Sparkles } from "lucide-react";
import {
  useGetMediaAiSuggestStatus,
  useSuggestCmsMediaTitle,
  getGetMediaAiSuggestStatusQueryKey,
  listMediaAiSuggestCandidates,
  bulkSuggestMediaTitles,
  getListCmsMediaQueryKey,
  getListLibraryAssetsQueryKey,
  type BulkSuggestMediaItemResult,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { createSuggestionGuard } from "@/lib/suggestion-guard";

const NOT_CONFIGURED_FALLBACK =
  "AI suggestions need Microsoft Foundry to be configured.";

/** Strip the "HTTP 503 Service Unavailable: " prefix from API errors. */
function errorText(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  return msg.replace(/^HTTP \d+[^:]*:\s*/, "");
}

export function useAiSuggestStatus() {
  const { data, isLoading } = useGetMediaAiSuggestStatus({
    query: {
      queryKey: getGetMediaAiSuggestStatusQueryKey(),
      staleTime: 5 * 60 * 1000,
    },
  });
  return {
    loading: isLoading,
    configured: !!data?.configured,
    provider: data?.configured ? data.provider : null,
    message: data?.configured ? null : (data?.message ?? NOT_CONFIGURED_FALLBACK),
  };
}

export function SuggestTitleTagsButton({
  mediaId,
  disabled,
  onSuggestion,
}: {
  mediaId: string;
  disabled?: boolean;
  /** Called only while `mediaId` is still the image on screen. */
  onSuggestion: (s: { title: string; tags: string[] }, mediaId: string) => void;
}) {
  const { toast } = useToast();
  const status = useAiSuggestStatus();
  const suggest = useSuggestCmsMediaTitle();
  // A suggestion belongs to the image it was requested for. If the editor
  // closes this image or switches to another before the reply arrives, the
  // reply is dropped so it can never fill (and be saved onto) another image.
  const guardRef = useRef(createSuggestionGuard(mediaId));
  const onSuggestionRef = useRef(onSuggestion);
  onSuggestionRef.current = onSuggestion;
  useEffect(() => {
    guardRef.current.setActive(mediaId);
  }, [mediaId]);
  useEffect(() => {
    const guard = guardRef.current;
    return () => guard.setActive(null);
  }, []);

  const run = () => {
    const requestedId = mediaId;
    void guardRef.current.run(
      requestedId,
      () => suggest.mutateAsync({ id: requestedId }),
      (s) => {
        onSuggestionRef.current(s, requestedId);
        toast({
          title: "Suggestion ready",
          description: "Review the title and tags, then save.",
        });
      },
      (e) =>
        toast({
          title: "Couldn't suggest a title",
          description: errorText(e),
          variant: "destructive",
        }),
    );
  };
  const pending = suggest.isPending && suggest.variables?.id === mediaId;

  const unavailable = !status.loading && !status.configured;
  return (
    <div className="flex flex-col items-start gap-1">
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={disabled || status.loading || unavailable || pending}
        onClick={run}
        title={
          unavailable
            ? (status.message ?? undefined)
            : `Suggest a title and tags with ${status.provider ?? "AI"}`
        }
        data-testid="button-suggest-title-tags"
      >
        {pending ? (
          <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
        ) : (
          <Sparkles className="h-3.5 w-3.5 mr-1.5" />
        )}
        {pending ? "Suggesting…" : "Suggest title & tags"}
      </Button>
      {!unavailable && status.provider && (
        <span className="text-[11px] text-muted-foreground" data-testid="text-suggest-provider">
          Uses {status.provider}
        </span>
      )}
      {unavailable && (
        <span
          className="text-[11px] text-muted-foreground"
          data-testid="text-suggest-unavailable"
        >
          {status.message}
        </span>
      )}
    </div>
  );
}

const BATCH_SIZE = 5;

type RunState = "idle" | "loading" | "running" | "done" | "stopped" | "error";

export function BulkAiTitlesDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const status = useAiSuggestStatus();
  const [state, setState] = useState<RunState>("idle");
  const [total, setTotal] = useState<number | null>(null);
  const [processed, setProcessed] = useState(0);
  const [counts, setCounts] = useState({ updated: 0, skipped: 0, failed: 0 });
  const [failures, setFailures] = useState<BulkSuggestMediaItemResult[]>([]);
  const [error, setError] = useState<string | null>(null);
  const stopRef = useRef(false);

  const reset = () => {
    setState("idle");
    setTotal(null);
    setProcessed(0);
    setCounts({ updated: 0, skipped: 0, failed: 0 });
    setFailures([]);
    setError(null);
  };

  const refreshLists = () => {
    qc.invalidateQueries({ queryKey: getListCmsMediaQueryKey() });
    qc.invalidateQueries({ queryKey: getListLibraryAssetsQueryKey() });
  };

  const run = async () => {
    reset();
    stopRef.current = false;
    setState("loading");
    let ids: string[];
    try {
      ids = (await listMediaAiSuggestCandidates()).ids;
    } catch (e) {
      setError(errorText(e));
      setState("error");
      return;
    }
    setTotal(ids.length);
    if (ids.length === 0) {
      setState("done");
      return;
    }
    setState("running");
    for (let i = 0; i < ids.length; i += BATCH_SIZE) {
      if (stopRef.current) {
        setState("stopped");
        refreshLists();
        return;
      }
      const batch = ids.slice(i, i + BATCH_SIZE);
      try {
        const r = await bulkSuggestMediaTitles({ ids: batch });
        setCounts((c) => ({
          updated: c.updated + r.updated,
          skipped: c.skipped + r.skipped,
          failed: c.failed + r.failed,
        }));
        const failed = r.results.filter((x) => x.outcome === "failed");
        if (failed.length) setFailures((f) => [...f, ...failed]);
      } catch (e) {
        // Count the whole batch as failed and keep going; a Foundry outage
        // stops the run instead of failing every remaining batch.
        setCounts((c) => ({ ...c, failed: c.failed + batch.length }));
        const msg = errorText(e);
        setFailures((f) => [
          ...f,
          ...batch.map((id) => ({ id, outcome: "failed" as const, reason: msg })),
        ]);
        if (/not configured|HTTP 503/i.test(String((e as Error)?.message))) {
          setError(msg);
          setProcessed(i + batch.length);
          setState("error");
          refreshLists();
          return;
        }
      }
      setProcessed(i + batch.length);
      if ((i / BATCH_SIZE) % 4 === 3) refreshLists();
    }
    setState("done");
    refreshLists();
  };

  const running = state === "loading" || state === "running";
  const pct = total ? Math.round((processed / total) * 100) : 0;
  const finished = state === "done" || state === "stopped" || state === "error";

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o && !running) {
          reset();
          onClose();
        }
      }}
    >
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-4 w-4" /> AI titles for untitled images
          </DialogTitle>
          <DialogDescription>
            Uses {status.provider ?? "AI"} to write a title and tags for every image
            still on a placeholder name (file names, stock ids, "Slide3"…).
            Titles an editor wrote are never changed, and existing tags are
            kept.
          </DialogDescription>
        </DialogHeader>

        {!status.loading && !status.configured ? (
          <p className="text-sm text-muted-foreground" data-testid="text-bulk-unavailable">
            {status.message}
          </p>
        ) : (
          <div className="space-y-3" data-testid="bulk-ai-progress">
            {state === "loading" && (
              <p className="text-sm text-muted-foreground">Finding untitled images…</p>
            )}
            {total !== null && total > 0 && (
              <>
                <Progress value={pct} />
                <p className="text-sm">
                  {processed} of {total} processed
                </p>
              </>
            )}
            {(state === "running" || finished) && total !== null && total > 0 && (
              <div className="grid grid-cols-3 gap-2 text-center text-sm">
                <div className="rounded-md border p-2">
                  <div className="text-lg font-semibold" data-testid="bulk-updated">{counts.updated}</div>
                  <div className="text-xs text-muted-foreground">Updated</div>
                </div>
                <div className="rounded-md border p-2">
                  <div className="text-lg font-semibold" data-testid="bulk-skipped">{counts.skipped}</div>
                  <div className="text-xs text-muted-foreground">Skipped</div>
                </div>
                <div className="rounded-md border p-2">
                  <div className="text-lg font-semibold" data-testid="bulk-failed">{counts.failed}</div>
                  <div className="text-xs text-muted-foreground">Failed</div>
                </div>
              </div>
            )}
            {state === "done" && total === 0 && (
              <p className="text-sm">Every image already has a title. Nothing to do.</p>
            )}
            {state === "done" && total !== null && total > 0 && (
              <p className="text-sm text-muted-foreground">Finished.</p>
            )}
            {state === "stopped" && (
              <p className="text-sm text-muted-foreground">Stopped. You can run it again to continue.</p>
            )}
            {error && <p className="text-sm text-destructive">{error}</p>}
            {failures.length > 0 && finished && (
              <details className="text-xs text-muted-foreground">
                <summary className="cursor-pointer">Why some failed</summary>
                <ul className="mt-1 max-h-32 overflow-y-auto space-y-0.5">
                  {failures.slice(0, 50).map((f) => (
                    <li key={f.id} className="truncate">
                      {f.id.slice(0, 8)}: {f.reason ?? "unknown error"}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}

        <DialogFooter>
          {running ? (
            <Button
              variant="outline"
              onClick={() => {
                stopRef.current = true;
              }}
              disabled={state === "loading"}
              data-testid="button-bulk-ai-stop"
            >
              Stop after this batch
            </Button>
          ) : (
            <>
              <Button
                variant="outline"
                onClick={() => {
                  reset();
                  onClose();
                }}
              >
                Close
              </Button>
              <Button
                onClick={run}
                disabled={status.loading || !status.configured}
                data-testid="button-bulk-ai-start"
              >
                <Sparkles className="h-4 w-4 mr-1.5" />
                {finished ? "Run again" : "Start"}
              </Button>
            </>
          )}
          {running && (
            <Button disabled>
              <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> Working…
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
