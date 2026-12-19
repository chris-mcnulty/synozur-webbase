import { Link } from "wouter";
import { motion } from "framer-motion";
import { ArrowRight, ExternalLink, FileText } from "lucide-react";
import { sectionId } from "@/lib/section-anchor";
import type {
  CollectionBlock,
  ResolvedCollectionItem,
} from "@/lib/api-landing-pages";

// Public renderer for a topic-collection section. The API has already
// resolved each item against its source and dropped anything that isn't
// publicly visible, so everything here is safe to show and link to.
// The whole item is one link (internal via wouter, external in a new tab).

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background";

function ItemLink({
  item,
  className,
  children,
}: {
  item: ResolvedCollectionItem;
  className: string;
  children: React.ReactNode;
}) {
  const cls = `${className} ${FOCUS}`;
  if (item.external) {
    return (
      <a href={item.url} target="_blank" rel="noopener noreferrer" className={cls}>
        {children}
      </a>
    );
  }
  return (
    <Link href={item.url} className={cls}>
      {children}
    </Link>
  );
}

function Thumb({ item, className }: { item: ResolvedCollectionItem; className: string }) {
  if (item.imageUrl) {
    return (
      <img
        src={item.imageUrl}
        alt=""
        loading="lazy"
        className={`${className} object-cover transition-transform duration-500 group-hover:scale-[1.03]`}
      />
    );
  }
  return (
    <div
      className={`${className} flex items-center justify-center bg-gradient-to-br from-primary/25 via-[#1a1033] to-[#0B0B1A]`}
      aria-hidden
    >
      <FileText className="h-8 w-8 text-primary/70" />
    </div>
  );
}

function Arrow({ external }: { external: boolean }) {
  return external ? (
    <ExternalLink className="h-3.5 w-3.5" aria-label="Opens in a new tab" />
  ) : (
    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
  );
}

function reveal(index: number) {
  return {
    initial: { opacity: 0, y: 12 },
    whileInView: { opacity: 1, y: 0 },
    viewport: { once: true, amount: 0.2 },
    transition: { duration: 0.35, delay: Math.min(index * 0.05, 0.3) },
  } as const;
}

// Brand violet is AA on light cards but ~3:1 on dark cards, so text labels
// use a lighter violet in dark mode (matching the resource-card "Open" label).
function CardsLayout({ items }: { items: ResolvedCollectionItem[] }) {
  return (
    <ul className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
      {items.map((item, i) => (
        <motion.li key={`${item.url}-${i}`} {...reveal(i)} data-testid={`collection-card-${i}`}>
          <ItemLink
            item={item}
            className="group flex h-full flex-col overflow-hidden rounded-2xl border border-border bg-card transition-colors hover:border-primary/60"
          >
            <div className="aspect-[16/9] overflow-hidden">
              <Thumb item={item} className="h-full w-full" />
            </div>
            <div className="flex flex-1 flex-col p-6">
              <span className="mb-2 text-[11px] font-medium uppercase tracking-widest text-primary dark:text-violet-300">
                {item.typeLabel}
              </span>
              <h3 className="mb-2 text-lg font-semibold leading-snug">{item.title}</h3>
              {item.description && (
                <p className="mb-4 line-clamp-4 flex-grow text-sm text-muted-foreground">
                  {item.description}
                </p>
              )}
              <span className="mt-auto inline-flex items-center gap-1 text-sm font-medium text-primary dark:text-violet-300">
                {item.external ? "Visit" : "Read more"}
                <Arrow external={item.external} />
              </span>
            </div>
          </ItemLink>
        </motion.li>
      ))}
    </ul>
  );
}

function GalleryLayout({ items }: { items: ResolvedCollectionItem[] }) {
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((item, i) => (
        <motion.li key={`${item.url}-${i}`} {...reveal(i)} data-testid={`collection-tile-${i}`}>
          <ItemLink
            item={item}
            className="group relative block aspect-[4/3] overflow-hidden rounded-2xl border border-border"
          >
            <Thumb item={item} className="absolute inset-0 h-full w-full" />
            <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-transparent" />
            <div className="absolute inset-x-0 bottom-0 p-5">
              <span className="mb-1 block text-[11px] font-medium uppercase tracking-widest text-violet-300">
                {item.typeLabel}
              </span>
              <h3 className="text-lg font-semibold leading-snug text-white">{item.title}</h3>
              {item.description && (
                <p className="mt-1 line-clamp-2 text-sm text-zinc-300">{item.description}</p>
              )}
            </div>
          </ItemLink>
        </motion.li>
      ))}
    </ul>
  );
}

function ListLayout({ items }: { items: ResolvedCollectionItem[] }) {
  return (
    <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
      {items.map((item, i) => (
        <motion.li key={`${item.url}-${i}`} {...reveal(i)} data-testid={`collection-row-${i}`}>
          <ItemLink
            item={item}
            className="group flex items-start gap-4 p-4 transition-colors hover:bg-muted/40 sm:gap-6 sm:p-5"
          >
            <div className="h-20 w-28 shrink-0 overflow-hidden rounded-lg sm:h-24 sm:w-36">
              <Thumb item={item} className="h-full w-full" />
            </div>
            <div className="min-w-0 flex-1">
              <span className="text-[11px] font-medium uppercase tracking-widest text-primary dark:text-violet-300">
                {item.typeLabel}
              </span>
              <h3 className="mt-1 text-base font-semibold leading-snug sm:text-lg">{item.title}</h3>
              {item.description && (
                <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{item.description}</p>
              )}
            </div>
            <span className="mt-1 hidden shrink-0 text-primary sm:block">
              <Arrow external={item.external} />
            </span>
          </ItemLink>
        </motion.li>
      ))}
    </ul>
  );
}

export function CollectionSection({ block }: { block: CollectionBlock }) {
  const items = block.resolvedItems ?? [];
  const viewAllUrl = block.viewAll?.url?.trim() || (block.variant === "insights" ? "/insights" : "/library");
  const viewAllLabel = block.viewAll?.label?.trim() || (block.variant === "insights" ? "View all Insights" : "View all");
  const external = /^https?:\/\//i.test(viewAllUrl);
  if (items.length === 0 && !block.heading && !block.viewAll?.enabled) return null;
  return (
    <section
      id={sectionId(block.heading ?? block.key)}
      className="scroll-mt-28 bg-background py-16 md:py-20"
      data-testid={`collection-${block.key}`}
    >
      <div className="container mx-auto max-w-6xl px-4">
        {(block.heading || block.intro) && (
          <div className="mb-10 max-w-2xl">
            {block.heading && (
              <h2 className="text-3xl font-bold tracking-tight md:text-4xl">{block.heading}</h2>
            )}
            {block.intro && <p className="mt-3 text-muted-foreground">{block.intro}</p>}
          </div>
        )}
        {items.length === 0 ? (
          <p className="text-muted-foreground">New resources are coming soon.</p>
        ) : block.layout === "list" ? (
          <ListLayout items={items} />
        ) : block.layout === "gallery" ? (
          <GalleryLayout items={items} />
        ) : (
          <CardsLayout items={items} />
        )}
        {block.viewAll?.enabled && (
          <div className="mt-8">
            <ItemLink
              item={{ kind: "external", title: viewAllLabel, description: "", imageUrl: "", url: viewAllUrl, external, typeLabel: "" }}
              className="group inline-flex items-center gap-2 rounded-full border border-primary px-6 py-3 text-sm font-semibold text-primary transition-colors hover:bg-primary/10 dark:text-violet-300"
            >
              {viewAllLabel}
              <Arrow external={external} />
            </ItemLink>
          </div>
        )}
      </div>
    </section>
  );
}
