import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, Save, X, Image as ImageIcon, Lock, Search } from "lucide-react";
import { isSyncedCollateralType } from "@workspace/api-zod";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { AdminLayout } from "@/components/admin/AdminLayout";
import { ActivityTab } from "@/components/admin/ActivityTab";
import { useAdminAccess } from "@/components/admin/AdminGate";
import { MediaPickerModal, mediaUrl } from "@/components/admin/MediaPickerModal";
import { TaxonomyPicker } from "@/components/admin/TaxonomyPicker";
import { CollateralResourcesEditor } from "@/components/admin/CollateralResourcesEditor";
import { PublishBlocksBanner } from "@/components/admin/PublishBlocksBanner";
import { CollateralSolutionsEditor } from "@/components/admin/CollateralSolutionsEditor";
import { OgImagePreview } from "@/components/admin/OgImagePreview";
import { useToast } from "@/hooks/use-toast";
import { CollateralCard } from "@/components/collateral-card";
import type { Collateral } from "@/data/collateral";
import type { MediaItem } from "@workspace/api-client-react";
import {
  useCmsListCollateral,
  useCmsCreateCollateral,
  useCmsUpdateCollateral,
  type CollateralItem,
  type UpsertCollateralBody,
} from "@workspace/api-client-react";
import { editorPathForSource } from "./_collateral-helpers";
import { collateralNoMetaDesc, insightNoMetaDesc, eventNoMetaDesc } from "./meta-desc-guard";
import { TopicCollectionsCard } from "@/components/admin/TopicCollectionsCard";

interface Props {
  id?: string;
}

const TYPES: { value: UpsertCollateralBody["type"]; label: string }[] = [
  { value: "white_paper", label: "White Paper" },
  { value: "webinar", label: "Webinar" },
  { value: "case_study", label: "Case Study" },
  { value: "podcast", label: "Podcast" },
  { value: "model", label: "Model" },
  { value: "training", label: "Workshop" },
  { value: "event", label: "Event" },
  { value: "insight", label: "Insight" },
];

// Types creatable via the generic library admin. Types with a dedicated
// source-of-truth table (white_paper, case_study, model, etc.) are
// excluded — those must be created in their type-specific editor so the
// canonical record exists and the upsertCollateralFromX sync runs.
const CREATABLE_TYPES = TYPES.filter((t) => !isSyncedCollateralType(t.value));

const PILLARS: { value: NonNullable<UpsertCollateralBody["pillar"]>; label: string }[] = [
  { value: "strategic", label: "Strategic Transformation" },
  { value: "technology", label: "Technology Transformation" },
  { value: "experiences", label: "Experiences" },
  { value: "gtm", label: "Go-to-Market" },
];

function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 96);
}

interface FormState {
  title: string;
  slug: string;
  type: UpsertCollateralBody["type"];
  pillar: string; // "" = none
  subtitle: string;
  description: string;
  heroImage: string;
  url: string;
  external: boolean;
  publishedAt: string; // YYYY-MM-DD
  featured: boolean;
  featuredRank: string;
  videoUrl: string;
  tagsText: string;
  active: boolean;
  // #100 — real foreign keys to the services/solutions tables replace the
  // fragile `pillar` string heuristic for filtered rails. Empty string = unset.
  serviceId: string;
  solutionId: string;
  seoTitle: string;
  seoDescription: string;
}

// `downloadUrl` is intentionally not in this form. As of #122 it is a
// server-side mirror of the first row in `collateral_resources`, refreshed
// on every resource mutation. Editors manage attachments through the
// Resources editor below.

const EMPTY: FormState = {
  title: "",
  slug: "",
  // Default to webinar — the first CREATABLE type. Synced types
  // (white_paper, case_study, model, …) are blocked from creation here.
  type: "webinar",
  pillar: "",
  subtitle: "",
  description: "",
  heroImage: "",
  url: "",
  external: false,
  publishedAt: "",
  featured: false,
  featuredRank: "",
  videoUrl: "",
  tagsText: "",
  active: true,
  serviceId: "",
  solutionId: "",
  seoTitle: "",
  seoDescription: "",
};

function fromItem(item: CollateralItem): FormState {
  // serviceId / solutionId are not yet in the generated CollateralItem type
  // (the OpenAPI spec is regenerated separately). Read them via a loose cast
  // so the UI can round-trip the FK fields once the server response carries
  // them (#100 / #100.5).
  const extra = item as unknown as {
    serviceId?: string | null;
    solutionId?: string | null;
  };
  return {
    title: item.title,
    slug: item.slug,
    type: item.type,
    pillar: item.pillar ?? "",
    subtitle: item.subtitle ?? "",
    description: item.description ?? "",
    heroImage: item.heroImage ?? "",
    url: item.url ?? "",
    external: !!item.external,
    publishedAt: item.publishedAt ?? "",
    featured: !!item.featured,
    featuredRank: item.featuredRank == null ? "" : String(item.featuredRank),
    videoUrl: item.videoUrl ?? "",
    tagsText: (item.tags ?? []).join(", "),
    active: item.active,
    serviceId: extra.serviceId ?? "",
    solutionId: extra.solutionId ?? "",
    seoTitle: (item as unknown as { seoTitle?: string | null }).seoTitle ?? "",
    seoDescription: (item as unknown as { seoDescription?: string | null }).seoDescription ?? "",
  };
}

function toPreviewItem(f: FormState): Collateral {
  const tags = f.tagsText
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
  return {
    id: "preview",
    slug: f.slug || "preview",
    type: f.type,
    title: f.title || "Untitled",
    subtitle: f.subtitle || undefined,
    description: f.description ?? "",
    heroImage: f.heroImage || "",
    pillar: (f.pillar || undefined) as Collateral["pillar"],
    tags,
    url: f.url || "#",
    external: f.external,
    publishedAt: f.publishedAt || "",
    featured: f.featured,
    featuredRank: f.featuredRank === "" ? undefined : Number(f.featuredRank),
    videoUrl: f.videoUrl || undefined,
  };
}

function toBody(f: FormState): UpsertCollateralBody {
  const tags = f.tagsText
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
  // `downloadUrl` deliberately omitted: it is server-derived from the first
  // collateral_resources row (see #122 / refreshDownloadUrlMirror). Including
  // it here would let a stale form value clobber the server-side mirror.
  const body: UpsertCollateralBody & {
    serviceId?: string | null;
    solutionId?: string | null;
  } = {
    title: f.title,
    slug: f.slug || null,
    type: f.type,
    pillar: (f.pillar || null) as UpsertCollateralBody["pillar"],
    subtitle: f.subtitle || null,
    description: f.description ?? "",
    heroImage: f.heroImage ?? "",
    url: f.url ?? "",
    external: f.external,
    publishedAt: f.publishedAt || null,
    featured: f.featured,
    featuredRank: f.featuredRank === "" ? null : Number(f.featuredRank),
    videoUrl: f.videoUrl || null,
    tags,
    active: f.active,
    serviceId: f.serviceId || null,
    solutionId: f.solutionId || null,
    seoTitle: f.seoTitle || null,
    seoDescription: f.seoDescription || null,
  };
  return body;
}

export default function CollateralEdit({ id }: Props) {
  const [, navigate] = useLocation();
  const qc = useQueryClient();
  const { toast } = useToast();
  const { access } = useAdminAccess();
  const isNew = !id;
  const canWrite = !!access?.isEditorOrAbove;

  // Services + solutions power the new FK pickers (#100).
  const servicesQ = useQuery({
    queryKey: ["admin-services-with-solutions"],
    queryFn: () => api.listServicesAdmin(),
  });
  const services = servicesQ.data?.items ?? [];
  const solutionsForService = useMemo(() => {
    return services.map((s) => ({
      id: s.id,
      slug: s.slug,
      title: s.title,
      solutions: s.solutions,
    }));
  }, [services]);

  const listQ = useCmsListCollateral();
  const all: CollateralItem[] = (listQ.data?.items ?? []) as CollateralItem[];
  const existing = id ? all.find((x) => x.id === id) ?? null : null;

  // sourceId distinguishes synced rows (mirrored from a source-of-truth
  // table) from standalone collateral. Synced rows lock content fields
  // and surface an "Edit at source" link. The generated CollateralItem
  // type doesn't expose sourceId yet (the OpenAPI spec is regenerated
  // separately), so read it via a loose cast — same pattern as serviceId
  // higher in fromItem().
  const sourceId =
    (existing as unknown as { sourceId?: string | null } | null)?.sourceId ?? null;
  const isSynced = !!sourceId;
  const sourceEditorPath = editorPathForSource(sourceId);

  // When this collateral row is a synced mirror with a known dedicated editor
  // (e.g. a workshop, white paper, model), redirect there immediately so there
  // is only one edit form. The generic collateral editor is only used for
  // standalone rows (no sourceId) or synced types without a dedicated editor.
  useEffect(() => {
    if (sourceEditorPath) {
      navigate(sourceEditorPath, { replace: true });
    }
  }, [sourceEditorPath, navigate]);

  // On a synced row, only curation fields (featured, featuredRank, active,
  // service/solution) are writable. Content fields are read-only here and
  // edited at the source.
  const contentReadOnly = isSynced;
  // Two derived flags simplify the field-level disabled wiring below.
  const contentDisabled = !canWrite || contentReadOnly;
  const curationDisabled = !canWrite;

  const [form, setForm] = useState<FormState>(EMPTY);
  const [slugTouched, setSlugTouched] = useState(false);
  const [showHeroPicker, setShowHeroPicker] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (existing && !loaded) {
      setForm(fromItem(existing));
      setSlugTouched(true);
      setLoaded(true);
    }
  }, [existing, loaded]);

  useEffect(() => {
    if (!slugTouched && form.title) {
      setForm((f) => ({ ...f, slug: slugify(f.title) }));
    }
  }, [form.title, slugTouched]);

  const update = (patch: Partial<FormState>) => setForm((f) => ({ ...f, ...patch }));

  const noMetaDesc =
    form.type === "insight"
      ? insightNoMetaDesc(form.description, form.seoDescription)
      : form.type === "event"
        ? eventNoMetaDesc(form.description, form.seoDescription)
        : collateralNoMetaDesc(form.description, form.seoDescription);

  const invalidatePublic = () => {
    qc.invalidateQueries({ queryKey: ["/api/cms/collateral"] });
    qc.invalidateQueries({ queryKey: ["collateral"] });
  };

  const createMut = useCmsCreateCollateral({
    mutation: {
      onSuccess: (item) => {
        toast({ title: "Library item created" });
        invalidatePublic();
        navigate(`/library/collateral/${item.id}/edit`);
      },
      onError: (e: Error) =>
        toast({ title: "Save failed", description: e.message, variant: "destructive" }),
    },
  });

  const updateMut = useCmsUpdateCollateral({
    mutation: {
      onSuccess: () => {
        toast({ title: "Library item saved" });
        invalidatePublic();
      },
      onError: (e: Error) =>
        toast({ title: "Save failed", description: e.message, variant: "destructive" }),
    },
  });

  const onSave = async () => {
    if (!isSynced && !form.title.trim()) {
      toast({ title: "Title is required", variant: "destructive" });
      return;
    }
    if (form.active && noMetaDesc) {
      toast({
        title: "Missing meta description",
        description:
          "This item is active but has no description or SEO description. Search engines will auto-generate a snippet — fill in at least one for better results.",
      });
    }
    if (id) {
      // Synced rows only allow curation fields (featured, featuredRank, active,
      // serviceId, solutionId). Sending content fields (title, type, etc.)
      // returns a 400 "Edit content at the source" from the server.
      const data = isSynced
        ? ({
            featured: form.featured,
            featuredRank: form.featuredRank === "" ? null : Number(form.featuredRank),
            active: form.active,
            serviceId: form.serviceId || null,
            solutionId: form.solutionId || null,
          } as unknown as Parameters<typeof updateMut.mutateAsync>[0]["data"])
        : toBody(form);
      await updateMut.mutateAsync({ id, data });
    } else {
      await createMut.mutateAsync({ data: toBody(form) });
    }
  };

  const handleHero = (m: MediaItem) => {
    update({ heroImage: mediaUrl(m) });
    setShowHeroPicker(false);
  };

  if (!isNew && listQ.isLoading && !existing) {
    return (
      <AdminLayout title="Edit Library Item">
        <div className="text-muted-foreground">Loading…</div>
      </AdminLayout>
    );
  }

  // Collateral covers webinar / white_paper / case_study / podcast / model /
  // training / event / insight. Videos and workshops have their own admin
  // pages and aren't reachable here. We map the few that have purpose-built
  // public detail routes to their kind; everything else falls back to the
  // generic `/library/:slug` viewer.
  const previewKind: import("@/lib/entity-registry").EntityKind =
    form.type === "white_paper"
      ? "white-paper"
      : form.type === "webinar"
        ? "webinar"
        : "library-item";

  return (
    <AdminLayout
      title={isNew ? "New Library Item" : `Edit: ${existing?.title ?? ""}`}
      crumbs={[
        { label: "Admin", href: "/" },
        { label: "Library", href: "/library/collateral" },
        { label: isNew ? "New" : existing?.title ?? "Edit" },
      ]}
      previewEntity={{
        kind: previewKind,
        id,
        slug: form.slug,
        isDraft: !form.publishedAt,
      }}
      actions={
        <div className="flex items-center gap-2">
          <Button variant="ghost" onClick={() => navigate("/library/collateral")}>
            <ArrowLeft className="h-4 w-4 mr-1" /> Back
          </Button>
          {canWrite && (
            <Button
              onClick={onSave}
              disabled={createMut.isPending || updateMut.isPending}
              data-testid="button-save-collateral"
            >
              <Save className="h-4 w-4 mr-1" />
              {createMut.isPending || updateMut.isPending ? "Saving…" : "Save"}
            </Button>
          )}
        </div>
      }
    >
      {!canWrite && (
        <div className="mb-4 rounded-md border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-sm text-amber-200">
          You have read-only access. Only editors and admins can change library items.
        </div>
      )}
      {id && <PublishBlocksBanner collateralId={id} />}
      {isSynced && (
        <div className="mb-4 rounded-md border border-blue-500/40 bg-blue-500/10 px-4 py-3 text-sm text-blue-100 flex items-start gap-3">
          <Lock className="h-4 w-4 mt-0.5 flex-shrink-0" />
          <div className="flex-1">
            <div className="font-medium">This item is synced from a source editor.</div>
            <div className="text-blue-200/80 mt-1">
              Title, description, body, hero image, tags, and other content
              fields are managed at the source and read-only here. You can
              still control carousel placement (featured, rank, active) and
              service/solution links from this page.
            </div>
            {sourceEditorPath && (
              <Link
                href={sourceEditorPath}
                className="inline-flex items-center gap-1 mt-2 font-medium text-blue-100 hover:text-white underline underline-offset-2"
              >
                Edit content at the source →
              </Link>
            )}
          </div>
        </div>
      )}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-6">
        <div className="space-y-4 min-w-0">
          <Card className="p-4 space-y-4">
            <div>
              <Label htmlFor="title">Title</Label>
              <Input
                id="title"
                value={form.title}
                onChange={(e) => update({ title: e.target.value })}
                disabled={!canWrite || contentReadOnly}
                data-testid="input-collateral-title"
                className="text-xl font-semibold h-11"
              />
            </div>
            <div>
              <Label htmlFor="slug">Slug</Label>
              <div className="flex items-center gap-2">
                <span className="text-sm text-muted-foreground">/white-papers/</span>
                <Input
                  id="slug"
                  value={form.slug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    update({ slug: slugify(e.target.value) });
                  }}
                  disabled={!canWrite || contentReadOnly}
                  data-testid="input-collateral-slug"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="type">Type</Label>
                <Select
                  value={form.type}
                  onValueChange={(v) => update({ type: v as UpsertCollateralBody["type"] })}
                  disabled={!canWrite || contentReadOnly}
                >
                  <SelectTrigger id="type" data-testid="select-collateral-type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(isNew ? CREATABLE_TYPES : TYPES).map((t) => (
                      <SelectItem key={t.value} value={t.value}>
                        {t.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {isNew && (
                  <p className="text-xs text-muted-foreground mt-1">
                    Whitepapers, case studies, models, videos, podcasts,
                    posts and events are created in their dedicated editors.
                  </p>
                )}
              </div>
              <div>
                <Label htmlFor="pillar">Pillar</Label>
                <Select
                  value={form.pillar || "__none__"}
                  onValueChange={(v) => update({ pillar: v === "__none__" ? "" : v })}
                  disabled={contentDisabled}
                >
                  <SelectTrigger id="pillar" data-testid="select-collateral-pillar">
                    <SelectValue placeholder="None" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">None</SelectItem>
                    {PILLARS.map((p) => (
                      <SelectItem key={p.value} value={p.value}>
                        {p.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="serviceId">Service</Label>
                <Select
                  value={form.serviceId || "__none__"}
                  onValueChange={(v) =>
                    update({
                      serviceId: v === "__none__" ? "" : v,
                      // Clear solution when the service changes if the chosen
                      // solution no longer belongs to the new parent.
                      solutionId:
                        v === "__none__"
                          ? ""
                          : solutionsForService
                                .find((s) => s.id === v)
                                ?.solutions.some((sol) => sol.id === form.solutionId)
                            ? form.solutionId
                            : "",
                    })
                  }
                  disabled={curationDisabled || servicesQ.isLoading}
                >
                  <SelectTrigger id="serviceId" data-testid="select-collateral-service">
                    <SelectValue placeholder="None" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">None</SelectItem>
                    {services.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground mt-1">
                  Powers service filtered rails. Replaces the pillar heuristic.
                </p>
              </div>
              <div>
                <Label htmlFor="solutionId">Solution</Label>
                <Select
                  value={form.solutionId || "__none__"}
                  onValueChange={(v) => update({ solutionId: v === "__none__" ? "" : v })}
                  disabled={curationDisabled || servicesQ.isLoading}
                >
                  <SelectTrigger id="solutionId" data-testid="select-collateral-solution">
                    <SelectValue placeholder="None" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">None</SelectItem>
                    {services.flatMap((s) =>
                      s.solutions.map((sol) => (
                        <SelectItem key={sol.id} value={sol.id}>
                          {s.title} — {sol.title}
                        </SelectItem>
                      )),
                    )}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <Label htmlFor="subtitle">Subtitle</Label>
              <Input
                id="subtitle"
                value={form.subtitle}
                onChange={(e) => update({ subtitle: e.target.value })}
                disabled={contentDisabled}
              />
            </div>
            <div>
              <Label htmlFor="description">Description</Label>
              <Textarea
                id="description"
                value={form.description}
                onChange={(e) => update({ description: e.target.value })}
                disabled={contentDisabled}
                rows={4}
                data-testid="input-collateral-description"
              />
            </div>
            <div>
              <Label htmlFor="tags">Tags (comma-separated)</Label>
              <Input
                id="tags"
                value={form.tagsText}
                onChange={(e) => update({ tagsText: e.target.value })}
                disabled={contentDisabled}
                placeholder="leadership, strategy, ai"
                data-testid="input-collateral-tags"
              />
            </div>
          </Card>

          <Card className="p-4 space-y-4">
            <div>
              <Label htmlFor="url">Canonical URL</Label>
              <Input
                id="url"
                value={form.url}
                onChange={(e) => update({ url: e.target.value })}
                disabled={contentDisabled || !form.external}
                placeholder="/case-studies/example or https://example.com"
                data-testid="input-collateral-url"
              />
              {!form.external && (
                <p className="text-xs text-muted-foreground mt-1">
                  Auto-derived from type and slug. Toggle "External link" to
                  override with an off-site URL.
                </p>
              )}
            </div>
            <div className="flex items-center justify-between">
              <Label htmlFor="external" className="text-sm font-medium">
                External link (opens in new tab)
              </Label>
              <Switch
                id="external"
                checked={form.external}
                onCheckedChange={(v) => update({ external: v })}
                disabled={contentDisabled}
              />
            </div>
            <div>
              <Label htmlFor="videoUrl">Video URL</Label>
              <Input
                id="videoUrl"
                value={form.videoUrl}
                onChange={(e) => update({ videoUrl: e.target.value })}
                disabled={contentDisabled}
              />
            </div>
            <div>
              <Label htmlFor="publishedAt">Published date</Label>
              <Input
                id="publishedAt"
                type="date"
                value={form.publishedAt}
                onChange={(e) => update({ publishedAt: e.target.value })}
                disabled={contentDisabled}
              />
            </div>
          </Card>

          {/* #122 — Resources editor. Replaces the single Download URL input
              with a list of attachments (slides, transcript, code repo, etc.).
              The first row becomes the public detail page's primary CTA;
              the legacy `downloadUrl` column is kept in sync server-side as
              a read-only mirror until it is dropped in a follow-up. */}
          <Card className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <Label className="text-base">Resources</Label>
                <p className="text-xs text-muted-foreground mt-1">
                  Companion files: slides, transcript, code repo link, follow-up
                  deck, etc. Drag to reorder.
                </p>
              </div>
            </div>
            {isNew ? (
              <p className="text-sm text-muted-foreground">
                Save this item first, then attach resources here.
              </p>
            ) : id ? (
              <CollateralResourcesEditor
                collateralId={id}
                canWrite={canWrite && !contentReadOnly}
              />
            ) : null}
          </Card>

          {/* SEO panel */}
          {form.active && noMetaDesc && (
            <div
              className="flex items-start gap-3 rounded-md border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200"
              data-testid="banner-no-meta-desc"
            >
              <AlertTriangle className="h-4 w-4 mt-0.5 flex-shrink-0" />
              <div>
                <span className="font-medium">No meta description.</span>{" "}
                This item is active but neither a description nor an SEO
                description is set. Search engines will auto-generate a snippet.{" "}
                {isSynced
                  ? "Edit the description at the source editor to fix this."
                  : "Expand the SEO panel below and fill in at least one for best results."}
              </div>
            </div>
          )}
          <Card className="p-4">
            <Collapsible>
              <CollapsibleTrigger asChild>
                <button
                  type="button"
                  className="flex w-full items-center justify-between text-left"
                  data-testid="seo-toggle"
                >
                  <div className="flex items-center gap-2">
                    <Search className="h-4 w-4 text-muted-foreground" />
                    <span className="text-sm font-semibold">SEO</span>
                  </div>
                  <span className="text-xs text-muted-foreground">Click to expand</span>
                </button>
              </CollapsibleTrigger>
              <CollapsibleContent className="space-y-3 mt-4">
                <div className="space-y-2">
                  <Label htmlFor="seoTitle">SEO Title</Label>
                  <Input
                    id="seoTitle"
                    placeholder={form.title || "Override page title for search engines"}
                    value={form.seoTitle}
                    onChange={(e) => update({ seoTitle: e.target.value })}
                    disabled={contentDisabled}
                    data-testid="input-seo-title"
                  />
                  <p className="text-xs text-muted-foreground">
                    Defaults to the item title. Keep under 65 characters for best results.
                  </p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="seoDescription">SEO Description</Label>
                  <Textarea
                    id="seoDescription"
                    rows={2}
                    placeholder="Override meta description shown in search results"
                    value={form.seoDescription}
                    onChange={(e) => update({ seoDescription: e.target.value })}
                    disabled={contentDisabled}
                    data-testid="input-seo-description"
                  />
                  <p className="text-xs text-muted-foreground">
                    Defaults to the item description. Aim for 70–160 characters.
                  </p>
                </div>
                {!form.heroImage && (
                  <div className="space-y-2">
                    <Label>Auto-generated social card</Label>
                    <OgImagePreview
                      kind="collateral"
                      id={isNew ? null : (existing?.id ?? null)}
                      updatedAt={existing?.updatedAt}
                    />
                    <p className="text-xs text-muted-foreground">
                      Shown on social shares when no hero image is set. Upload a
                      hero image above to use it as the card instead.
                    </p>
                  </div>
                )}
              </CollapsibleContent>
            </Collapsible>
          </Card>
        </div>

        <aside className="space-y-4">
          <TopicCollectionsCard kind="collateral" refId={id} />
          <Card className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <Label className="text-sm font-medium">Library card</Label>
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
                Live
              </span>
            </div>
            <div data-testid="preview-collateral-card" className="pointer-events-none">
              <CollateralCard item={toPreviewItem(form)} variant="grid" />
            </div>
            <p className="text-xs text-muted-foreground">
              How this item will appear in the /library grid. Unsaved changes shown.
            </p>
          </Card>

          <Card className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <Label className="text-sm font-medium">Home carousel hero</Label>
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
                Live
              </span>
            </div>
            {/*
              The public carousel variant renders at md:h-[min(70vh,640px)]
              on desktop, so a 1:1 render in the 320px aside would be far
              too tall. Render the card at its real desktop footprint
              (~480x640) inside a scaled wrapper so proportions match what
              users see on the home page, then clip to the wrapper's
              shrunk box.
            */}
            <div
              data-testid="preview-collateral-hero"
              className="pointer-events-none mx-auto overflow-hidden"
              style={{ width: 288, height: 384 }}
            >
              <div
                style={{
                  width: 480,
                  height: 640,
                  transform: "scale(0.6)",
                  transformOrigin: "top left",
                }}
              >
                <CollateralCard item={toPreviewItem(form)} variant="carousel" />
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              How this item will appear in the home page featured carousel
              (only shown when Featured is on).
            </p>
          </Card>

          <Card className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <Label className="text-sm font-medium">Active</Label>
              <Switch
                checked={form.active}
                onCheckedChange={(v) => update({ active: v })}
                disabled={!canWrite}
                data-testid="switch-collateral-active"
              />
            </div>
            <div className="flex items-center justify-between">
              <Label className="text-sm font-medium">Featured</Label>
              <Switch
                checked={form.featured}
                onCheckedChange={(v) => update({ featured: v })}
                disabled={!canWrite}
                data-testid="switch-collateral-featured"
              />
            </div>
            <div>
              <Label htmlFor="featuredRank">Featured rank</Label>
              <Input
                id="featuredRank"
                type="number"
                value={form.featuredRank}
                onChange={(e) => update({ featuredRank: e.target.value })}
                disabled={!canWrite || !form.featured}
                placeholder="e.g. 1, 2, 3"
                data-testid="input-collateral-featured-rank"
              />
              <p className="text-xs text-muted-foreground mt-1">
                Lower numbers appear first in the home carousel.
              </p>
            </div>
          </Card>

          <Card className="p-4 space-y-3">
            <Label className="text-sm font-medium">Hero image</Label>
            <div className="aspect-video w-full rounded-md border border-border bg-muted overflow-hidden flex items-center justify-center">
              {form.heroImage ? (
                <img src={form.heroImage} alt="Hero" className="h-full w-full object-cover" />
              ) : (
                <ImageIcon className="h-6 w-6 text-muted-foreground" />
              )}
            </div>
            <Input
              value={form.heroImage}
              onChange={(e) => update({ heroImage: e.target.value })}
              disabled={contentDisabled}
              placeholder="Image URL"
              data-testid="input-collateral-hero-image"
            />
            <div className="flex gap-2">
              {canWrite && !contentReadOnly && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setShowHeroPicker(true)}
                  data-testid="button-pick-collateral-hero"
                >
                  {form.heroImage ? "Change" : "Pick image"}
                </Button>
              )}
              {canWrite && !contentReadOnly && form.heroImage && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => update({ heroImage: "" })}
                >
                  <X className="h-4 w-4 mr-1" /> Remove
                </Button>
              )}
            </div>
          </Card>

          {!isNew && (
            <Card className="p-4">
              <TaxonomyPicker
                entityType="collateral"
                entityId={id ?? null}
                canWrite={canWrite}
              />
            </Card>
          )}

          {!isNew && existing && (
            <Card className="p-4 space-y-2 text-xs text-muted-foreground">
              <div>
                Updated{" "}
                {new Date(existing.updatedAt).toLocaleString("en-US", {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
              </div>
              <div className="font-mono break-all">{existing.id}</div>
            </Card>
          )}
        </aside>
      </div>

      <MediaPickerModal
        open={showHeroPicker}
        onClose={() => setShowHeroPicker(false)}
        onSelect={handleHero}
        categorySlug="case-study"
        kind="image"
      />
      {id && (
        <Card className="p-4 space-y-3 mt-6">
          <div>
            <h3 className="font-semibold text-sm uppercase tracking-wider text-muted-foreground">
              Linked solutions
            </h3>
            <p className="text-xs text-muted-foreground">
              Pin this item to one or more solutions. It will appear in
              each linked solution's "Related resources" section.
            </p>
          </div>
          <CollateralSolutionsEditor
            collateralId={id}
            canWrite={canWrite}
          />
        </Card>
      )}
      <div className="mt-6">
        <ActivityTab entity="collateral" entityId={id} />
      </div>
    </AdminLayout>
  );
}
