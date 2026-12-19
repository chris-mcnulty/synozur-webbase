import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { PlayCircle } from "lucide-react";
import { Meta } from "@/lib/meta";
import { useParentPage } from "@/lib/parent-page";
import {
  api,
  VIDEO_CATEGORIES,
  type VideoCategory,
  type VideoDto,
  type VideoListResult,
} from "@/lib/api";

const PAGE_SIZE = 12;

const CATEGORY_LABELS: Record<VideoCategory, string> = {
  interview: "Interview",
  webinar: "Webinar",
  demo: "Demo",
  talk: "Talk",
  clip: "Clip",
  other: "Video",
};

export function VideoCard({
  item,
  dateLabel,
}: {
  item: VideoDto;
  dateLabel?: string | null;
}) {
  const thumbnail = item.thumbnailUrl || item.heroImage;
  return (
    <Link
      href={`/videos/${item.slug}`}
      className="group block rounded-2xl overflow-hidden border border-border/60 bg-card hover:border-primary/40 transition-colors"
      data-testid={`card-video-${item.slug}`}
    >
        <div className="aspect-video relative overflow-hidden bg-muted">
          {thumbnail ? (
            <img
              src={thumbnail}
              alt={item.heroImageAlt || item.title}
              className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-muted-foreground">
              <PlayCircle className="h-12 w-12" />
            </div>
          )}
          <div className="absolute top-3 left-3 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/60 backdrop-blur text-white text-[10px] tracking-[0.2em] uppercase font-semibold">
            {CATEGORY_LABELS[item.category]}
          </div>
          {item.videoUrl && (
            <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity bg-black/30">
              <PlayCircle className="h-14 w-14 text-white" />
            </div>
          )}
        </div>
        <div className="p-5">
          {dateLabel && (
            <p className="text-xs uppercase tracking-[0.15em] text-muted-foreground mb-1.5">
              {dateLabel}
            </p>
          )}
          <h3 className="font-semibold text-lg leading-snug mb-2 group-hover:text-primary transition-colors line-clamp-2">
            {item.title}
          </h3>
          {item.shortDescription && (
            <p className="text-sm text-muted-foreground line-clamp-3">{item.shortDescription}</p>
          )}
          {item.tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-4">
              {item.tags.slice(0, 3).map((t) => (
                <span
                  key={t}
                  className="px-2 py-0.5 rounded-full text-[10px] uppercase tracking-[0.15em] bg-muted border border-border text-muted-foreground"
                >
                  {t}
                </span>
              ))}
            </div>
          )}
        </div>
    </Link>
  );
}

export function VideoCardSkeleton() {
  return (
    <div className="rounded-2xl overflow-hidden border border-border/60 bg-card">
      <div className="aspect-video bg-muted animate-pulse" />
      <div className="p-5 space-y-3">
        <div className="h-5 bg-muted rounded animate-pulse" />
        <div className="h-4 bg-muted rounded w-4/5 animate-pulse" />
        <div className="h-4 bg-muted rounded w-3/5 animate-pulse" />
      </div>
    </div>
  );
}

function buildVideosQuery(
  category: VideoCategory | undefined,
  q: string,
  page: number,
): string {
  const n = new URLSearchParams();
  if (category) n.set("category", category);
  if (q.trim()) n.set("q", q.trim());
  if (page > 1) n.set("page", String(page));
  const s = n.toString();
  return s ? `?${s}` : "";
}

export default function Videos() {
  const [, navigate] = useLocation();
  const search = useSearch();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const categoryParam = params.get("category") ?? "";
  const category = (VIDEO_CATEGORIES as readonly string[]).includes(categoryParam)
    ? (categoryParam as VideoCategory)
    : undefined;
  const q = params.get("q") ?? "";
  const page = Math.max(1, parseInt(params.get("page") ?? "1", 10) || 1);

  const [result, setResult] = useState<VideoListResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [qInput, setQInput] = useState(q);

  useEffect(() => {
    setQInput(q);
  }, [q]);

  useEffect(() => {
    let cancelled = false;
    setResult(null);
    setError(null);
    api
      .listVideos({ category, q: q || undefined, page, pageSize: PAGE_SIZE })
      .then((res) => {
        if (!cancelled) setResult(res);
      })
      .catch(() => {
        if (!cancelled) {
          setError("We couldn't load videos right now. Please try again.");
          setResult({ total: 0, page, pageSize: PAGE_SIZE, items: [] });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [category, q, page]);

  function setCategory(next: VideoCategory | "") {
    navigate(`/videos${buildVideosQuery(next || undefined, q, 1)}`);
  }

  function submitSearch(e: React.FormEvent) {
    e.preventDefault();
    navigate(`/videos${buildVideosQuery(category, qInput, 1)}`);
  }

  function clearAll() {
    setQInput("");
    navigate("/videos");
  }

  const hasFilters = Boolean(category || q.trim());

  const totalPages = result ? Math.max(1, Math.ceil(result.total / PAGE_SIZE)) : 1;

  const copy = useParentPage("videos", {
    heroEyebrow: "Videos",
    heroHeadline: "Videos",
    heroSubhead:
      "Conversations, interviews, and recorded webinars from Synozur — watch on your schedule.",
    seoTitle: "Videos",
    seoDescription:
      "Watch interviews, webinars, and conversations from Synozur leaders and partners.",
  });

  return (
    <div className="w-full">
      <Meta
        title={copy.seoTitle}
        description={copy.seoDescription}
        path="/videos"
        image={copy.ogImage}
      />

      <section className="relative overflow-hidden bg-[#0B0B1A] py-24 md:py-32">
        <div aria-hidden="true" className="absolute inset-0 nebula-gradient opacity-25" />
        <div className="container relative z-10 mx-auto px-4 max-w-4xl">
          <p className="text-sm uppercase tracking-widest text-primary mb-4">{copy.heroEyebrow}</p>
          <h1 className="text-5xl md:text-7xl font-bold tracking-tight text-white mb-6">
            {copy.heroHeadline}
          </h1>
          <p className="text-xl md:text-2xl text-zinc-300 leading-relaxed max-w-3xl">
            {copy.heroSubhead}
          </p>
          {copy.introHtml && (
            <div
              className="prose prose-invert max-w-3xl mt-6 text-zinc-300"
              dangerouslySetInnerHTML={{ __html: copy.introHtml }}
            />
          )}
        </div>
      </section>

      <section className="bg-background py-12">
        <div className="container mx-auto px-4 max-w-6xl">
          <div className="mb-8 flex flex-col md:flex-row md:items-center gap-4 justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                aria-pressed={!category}
                onClick={() => setCategory("")}
                className={
                  "px-3 py-1.5 rounded-full text-sm border transition-colors " +
                  (!category
                    ? "bg-primary text-primary-foreground border-primary"
                    : "border-border text-muted-foreground hover:text-foreground")
                }
                data-testid="filter-video-all"
              >
                All
              </button>
              {VIDEO_CATEGORIES.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-pressed={category === c}
                  onClick={() => setCategory(c)}
                  className={
                    "px-3 py-1.5 rounded-full text-sm border transition-colors " +
                    (category === c
                      ? "bg-primary text-primary-foreground border-primary"
                      : "border-border text-muted-foreground hover:text-foreground")
                  }
                  data-testid={`filter-video-${c}`}
                >
                  {CATEGORY_LABELS[c]}
                </button>
              ))}
            </div>
            <form onSubmit={submitSearch} className="flex items-center gap-2">
              <label htmlFor="videos-search" className="sr-only">
                Search videos
              </label>
              <input
                id="videos-search"
                type="search"
                value={qInput}
                onChange={(e) => setQInput(e.target.value)}
                placeholder="Search videos…"
                className="px-3 py-2 rounded-md border border-border bg-card text-sm w-64"
              />
              <button
                type="submit"
                className="px-3 py-2 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90"
              >
                Search
              </button>
              {hasFilters && (
                <button
                  type="button"
                  onClick={clearAll}
                  className="px-3 py-2 rounded-md border border-border text-sm hover:bg-muted"
                  data-testid="filter-video-clear"
                >
                  Clear
                </button>
              )}
            </form>
          </div>

          {!result ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {Array.from({ length: 6 }).map((_, i) => (
                <VideoCardSkeleton key={i} />
              ))}
            </div>
          ) : error ? (
            <div className="rounded-2xl border border-destructive/40 bg-destructive/10 p-10 text-center text-destructive">
              {error}
            </div>
          ) : result.items.length === 0 ? (
            <div className="rounded-2xl border border-border/60 bg-card p-12 text-center text-muted-foreground">
              <p>
                {q
                  ? `No videos match “${q}”${category ? ` in ${CATEGORY_LABELS[category]}` : ""}.`
                  : category
                    ? `No ${CATEGORY_LABELS[category].toLowerCase()} videos yet.`
                    : "No videos yet."}
              </p>
              {hasFilters && (
                <button
                  type="button"
                  onClick={clearAll}
                  className="mt-4 inline-flex items-center px-4 py-2 rounded-md border border-border text-sm font-medium text-foreground hover:bg-muted"
                  data-testid="filter-video-reset-empty"
                >
                  Clear filters
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {result.items.map((item) => (
                  <VideoCard key={item.id} item={item} />
                ))}
              </div>

              {totalPages > 1 && (
                <div className="flex items-center justify-center gap-3 mt-10">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => {
                      navigate(`/videos${buildVideosQuery(category, q, page - 1)}`);
                    }}
                    className="px-4 py-2 rounded-md border border-border text-sm disabled:opacity-40 hover:bg-muted"
                  >
                    Previous
                  </button>
                  <span className="text-sm text-muted-foreground">
                    Page {page} of {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => {
                      navigate(`/videos${buildVideosQuery(category, q, page + 1)}`);
                    }}
                    className="px-4 py-2 rounded-md border border-border text-sm disabled:opacity-40 hover:bg-muted"
                  >
                    Next
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </section>
    </div>
  );
}
