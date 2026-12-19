import { useEffect, useMemo, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { Meta } from "@/lib/meta";
import { useParentPage } from "@/lib/parent-page";
import { CollateralCard, CollateralCardSkeleton } from "@/components/collateral-card";
import { fetchLibrary, type ListResult } from "@/data/collateral";

const PAGE_SIZE = 9;

function buildItemsQuery(topic: string, q: string, page: number): string {
  const next = new URLSearchParams();
  if (topic.trim()) next.set("topic", topic.trim());
  if (q.trim()) next.set("q", q.trim());
  if (page > 1) next.set("page", String(page));
  const s = next.toString();
  return s ? `?${s}` : "";
}

export default function Items() {
  const [, navigate] = useLocation();
  const search = useSearch();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const topic = params.get("topic") ?? "";
  const q = params.get("q") ?? "";
  const page = Math.max(1, parseInt(params.get("page") ?? "1", 10) || 1);

  const [result, setResult] = useState<ListResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [topicInput, setTopicInput] = useState(topic);
  const [qInput, setQInput] = useState(q);

  useEffect(() => {
    setTopicInput(topic);
  }, [topic]);

  useEffect(() => {
    setQInput(q);
  }, [q]);

  useEffect(() => {
    let cancelled = false;
    setResult(null);
    setError(null);
    fetchLibrary({ type: ["white_paper"], topic, q, page, pageSize: PAGE_SIZE })
      .then((res) => {
        if (!cancelled) setResult(res);
      })
      .catch(() => {
        if (!cancelled) {
          setError("We couldn't load white papers right now. Please try again.");
          setResult({ total: 0, page, pageSize: PAGE_SIZE, items: [] });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [topic, q, page]);

  function submitSearch(e: React.FormEvent) {
    e.preventDefault();
    navigate(`/items${buildItemsQuery(topicInput, qInput, 1)}`);
  }

  function clearAll() {
    setTopicInput("");
    setQInput("");
    navigate("/items");
  }

  const hasFilters = Boolean(topic.trim() || q.trim());

  const totalPages = result ? Math.max(1, Math.ceil(result.total / PAGE_SIZE)) : 1;

  const copy = useParentPage("items", {
    heroEyebrow: "White Papers",
    heroHeadline: "White Papers",
    heroSubhead:
      "Deep dives, frameworks, and practical playbooks from the Synozur team.",
    seoTitle: "White Papers",
    seoDescription:
      "Read Synozur white papers on transformation strategy, technology, AI, experiences, and go-to-market.",
  });

  return (
    <div className="w-full">
      <Meta
        title={copy.seoTitle}
        description={copy.seoDescription}
        path="/items"
        image={copy.ogImage}
      />

      <section className="bg-[#0B0B1A] pt-20 pb-8 md:pt-24 md:pb-12">
        <div className="container mx-auto px-4 max-w-6xl">
          <p className="text-sm uppercase tracking-[0.25em] text-primary mb-4">{copy.heroEyebrow}</p>
          <h1 className="text-4xl md:text-6xl font-bold tracking-tight text-white mb-4">
            {copy.heroHeadline}
          </h1>
          <p className="text-lg md:text-xl text-zinc-300 max-w-3xl">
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

      <section className="bg-background py-8 md:py-12">
        <div className="container mx-auto px-4 max-w-6xl">
          <div className="mb-8 flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="flex items-center gap-3">
              <label
                htmlFor="items-topic"
                className="text-xs uppercase tracking-[0.2em] text-muted-foreground"
              >
                Topic
              </label>
              <input
                id="items-topic"
                type="text"
                value={topicInput}
                onChange={(e) => {
                  const nextTopic = e.target.value;
                  setTopicInput(nextTopic);
                  navigate(`/items${buildItemsQuery(nextTopic, q, 1)}`);
                }}
                placeholder="Filter by topic…"
                className="px-3 py-2 rounded-md border border-border bg-card text-sm w-64"
              />
            </div>
            <form onSubmit={submitSearch} className="flex items-center gap-2">
              <label htmlFor="items-search" className="sr-only">
                Search white papers
              </label>
              <input
                id="items-search"
                type="search"
                value={qInput}
                onChange={(e) => setQInput(e.target.value)}
                placeholder="Search white papers…"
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
                  data-testid="filter-items-clear"
                >
                  Clear
                </button>
              )}
            </form>
          </div>

          {!result ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {Array.from({ length: 6 }).map((_, i) => (
                <CollateralCardSkeleton key={i} />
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
                  ? `No white papers match “${q}”${topic ? " with this topic" : ""}.`
                  : topic
                    ? "No white papers match this topic yet."
                    : "No white papers yet."}
              </p>
              {hasFilters && (
                <button
                  type="button"
                  onClick={clearAll}
                  className="mt-4 inline-flex items-center px-4 py-2 rounded-md border border-border text-sm font-medium text-foreground hover:bg-muted"
                  data-testid="filter-items-reset-empty"
                >
                  Clear filters
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {result.items.map((item) => (
                  <CollateralCard key={item.id} item={item} />
                ))}
              </div>

              {totalPages > 1 && (
                <div className="flex items-center justify-center gap-3 mt-10">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => {
                      navigate(`/items${buildItemsQuery(topic, q, page - 1)}`);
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
                      navigate(`/items${buildItemsQuery(topic, q, page + 1)}`);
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
