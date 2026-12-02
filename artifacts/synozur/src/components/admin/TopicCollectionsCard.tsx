import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Library, Plus } from "lucide-react";
import { AppLink } from "@/components/ui/app-link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import {
  newTopicCollectionPath,
  topicCollectionsApi,
  type CollectionMembershipRow,
} from "@/lib/api-landing-pages";

// Item-side "Include in topic collections" checklist. Ticking a box adds
// this item to the end of that collection section (manual order is kept
// on the collection page); unticking removes it. Changes save immediately.
//
// `kind` matches the collection item kinds, plus "event" / "workshop",
// which the server maps to their Library entry.

export function TopicCollectionsCard({
  kind,
  refId,
  disabled,
}: {
  kind: string;
  refId: string | null | undefined;
  disabled?: boolean;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const queryKey = ["topic-collection-membership", kind, refId];
  const q = useQuery({
    queryKey,
    queryFn: () => topicCollectionsApi.membership(kind, refId!),
    enabled: Boolean(refId),
  });
  const mut = useMutation({
    mutationFn: (row: CollectionMembershipRow & { next: boolean }) =>
      topicCollectionsApi.setMembership({
        kind,
        refId: refId!,
        pageId: row.pageId,
        sectionKey: row.sectionKey,
        member: row.next,
      }),
    onSuccess: (data) => {
      qc.setQueryData(queryKey, (prev: typeof q.data) => ({
        available: true,
        ref: prev?.ref,
        items: data.items,
      }));
      qc.invalidateQueries({ queryKey: ["admin-landing-page"] });
      qc.invalidateQueries({ queryKey: ["admin-landing-pages"] });
    },
    onError: (err: Error) =>
      toast({ title: "Couldn't update collection", description: err.message, variant: "destructive" }),
  });
  // Opens a new collection page with this item already in its collection
  // section. Uses the server-normalized ref (events / workshops map to
  // their Library entry).
  const createHref = q.data?.ref ? newTopicCollectionPath(q.data.ref) : null;

  return (
    <Card data-testid="card-topic-collections">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Library className="h-4 w-4" />
          Topic collections
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        {!refId && (
          <p className="text-muted-foreground">Save this item first, then add it to collections.</p>
        )}
        {refId && q.isLoading && <p className="text-muted-foreground">Loading…</p>}
        {q.error && (
          <p className="text-destructive">Couldn't load collections: {(q.error as Error).message}</p>
        )}
        {q.data && !q.data.available && (
          <p className="text-muted-foreground">
            This item isn't in the Library yet, so it can't be added to a collection.
          </p>
        )}
        {q.data?.available && q.data.items.length === 0 && (
          <div className="space-y-1.5">
            <p className="text-muted-foreground">
              No topic collections yet. A collection is a curated set of resources on a
              landing page.
            </p>
            {createHref && !disabled && (
              <AppLink
                href={createHref}
                className="inline-flex items-center gap-1 font-medium text-primary"
                data-testid="link-create-topic-collection"
                asChild
              >
                <Plus className="h-3.5 w-3.5" />
                Create a topic collection
              </AppLink>
            )}
          </div>
        )}
        {q.data?.available &&
          q.data.items.map((row) => {
            const id = `tc-${row.pageId}-${row.sectionKey}`;
            const multiSection =
              q.data!.items.filter((r) => r.pageId === row.pageId).length > 1;
            return (
              <label
                key={id}
                htmlFor={id}
                className="flex cursor-pointer items-start gap-2 rounded-md p-1.5 hover:bg-muted/50"
              >
                <Checkbox
                  id={id}
                  checked={row.member}
                  disabled={disabled || mut.isPending}
                  onCheckedChange={(v) => mut.mutate({ ...row, next: v === true })}
                  data-testid={`checkbox-${id}`}
                />
                <span className="min-w-0 leading-tight">
                  <span className="block font-medium">{row.pageTitle}</span>
                  <span className="block text-xs text-muted-foreground">
                    {multiSection ? `${row.sectionHeading} · ` : ""}
                    {row.pageStatus === "published" ? `/${row.pageSlug}` : row.pageStatus}
                  </span>
                </span>
              </label>
            );
          })}
        {q.data?.available && q.data.items.length > 0 && (
          <p className="pt-1 text-[11px] text-muted-foreground">
            New additions go to the end of the section. Unpublished items stay hidden until
            published.
          </p>
        )}
        {q.data?.available && q.data.items.length > 0 && createHref && !disabled && (
          <AppLink
            href={createHref}
            className="inline-flex items-center gap-1 pt-1 text-xs font-medium text-primary"
            data-testid="link-new-collection-with-item"
            asChild
          >
            <Plus className="h-3 w-3" />
            New collection with this item
          </AppLink>
        )}
      </CardContent>
    </Card>
  );
}
