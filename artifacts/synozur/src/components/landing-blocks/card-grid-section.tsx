import { Link } from "wouter";
import { motion } from "framer-motion";
import { ArrowRight, ExternalLink } from "lucide-react";
import { sectionId } from "@/lib/section-anchor";
import type { CardGridBlock, CardGridCard, CardGridStyle } from "@/lib/api-landing-pages";
import { isExternalHref } from "./landing-cta";

// Card grid used by the public landing-page renderer and the admin block
// preview, so both always show the same layout.

const LEVEL_CLASS_FALLBACK =
  "bg-zinc-500/10 text-zinc-700 dark:text-zinc-300 ring-1 ring-inset ring-zinc-400/20";

// Level badges pair a dark text shade for light-theme cards with a light
// shade for dark-theme cards so both pass WCAG AA on the tinted background.
const LEVEL_CLASS: Record<string, string> = {
  Beginner:
    "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 ring-1 ring-inset ring-emerald-400/20",
  Intermediate:
    "bg-amber-500/10 text-amber-800 dark:text-amber-300 ring-1 ring-inset ring-amber-400/20",
  Advanced:
    "bg-fuchsia-500/10 text-fuchsia-700 dark:text-fuchsia-300 ring-1 ring-inset ring-fuchsia-400/20",
};

export function CardGridSection(block: CardGridBlock) {
  const style: CardGridStyle = block.cardStyle ?? "standard";
  return (
    <section
      id={sectionId(block.heading)}
      data-card-style={style}
      className="scroll-mt-28 bg-background py-20 md:py-24"
    >
      <div className="container mx-auto max-w-6xl px-4">
        {(block.heading || block.intro) && (
          <div className="mb-10 max-w-2xl">
            {block.heading && (
              <h2 className="text-3xl font-bold tracking-tight md:text-4xl">
                {block.heading}
              </h2>
            )}
            {block.intro && (
              <p className="mt-3 text-muted-foreground">{block.intro}</p>
            )}
          </div>
        )}
        <ul className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {block.cards.map((c, i) => (
            <CardItem key={`${c.code ?? c.title}-${i}`} card={c} index={i} style={style} />
          ))}
        </ul>
      </div>
    </section>
  );
}

function LevelBadge({ level }: { level: string }) {
  return (
    <span
      data-testid="card-level-badge"
      className={
        "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide " +
        (LEVEL_CLASS[level] ?? LEVEL_CLASS_FALLBACK)
      }
    >
      {level}
    </span>
  );
}

function OpenLabel({ url }: { url: string }) {
  // Brand violet is AA on light cards but ~3:1 on dark cards; use a lighter violet in dark mode.
  return (
    <span
      data-testid="card-open-label"
      className="inline-flex shrink-0 items-center gap-1 font-medium text-primary dark:text-violet-300 group-hover:gap-1.5 transition-all"
    >
      Open
      {isExternalHref(url) ? (
        <ExternalLink className="h-3 w-3" />
      ) : (
        <ArrowRight className="h-3 w-3" />
      )}
    </span>
  );
}

function StandardCardBody({ card: c }: { card: CardGridCard }) {
  return (
    <>
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
          {c.code ?? ""}
        </span>
        {c.level && <LevelBadge level={c.level} />}
      </div>
      <h3 className="mb-2 text-lg font-semibold leading-snug">{c.title}</h3>
      {c.description && (
        <p className="mb-4 flex-grow text-sm text-muted-foreground">{c.description}</p>
      )}
      <div className="flex items-center justify-between text-xs">
        <span className="text-muted-foreground">{c.source ?? ""}</span>
        {c.url && <OpenLabel url={c.url} />}
      </div>
    </>
  );
}

// Statistic style: the Code value is the headline figure (e.g. "73%",
// "3.1x", "$4.2M"); the title is the supporting sentence and the source
// is a small citation.
function StatisticCardBody({ card: c }: { card: CardGridCard }) {
  return (
    <>
      <div className="mb-4 flex items-start justify-between gap-3">
        {c.code ? (
          <span
            data-testid="card-statistic"
            className="min-w-0 text-4xl font-bold leading-none tracking-tight text-primary [overflow-wrap:anywhere] dark:text-violet-300 md:text-5xl"
          >
            {c.code}
          </span>
        ) : (
          <span />
        )}
        {c.level && <LevelBadge level={c.level} />}
      </div>
      <h3 className="mb-2 text-base font-medium leading-snug text-foreground">{c.title}</h3>
      {c.description && (
        <p className="mb-4 text-sm text-muted-foreground">{c.description}</p>
      )}
      <div className="mt-auto flex items-end justify-between gap-3 pt-2 text-xs">
        {c.source ? (
          <cite
            data-testid="card-statistic-source"
            className="not-italic text-muted-foreground"
          >
            Source: {c.source}
          </cite>
        ) : (
          <span />
        )}
        {c.url && <OpenLabel url={c.url} />}
      </div>
    </>
  );
}

function CardItem({
  card: c,
  index,
  style,
}: {
  card: CardGridCard;
  index: number;
  style: CardGridStyle;
}) {
  const inner = (
    <div className="group flex h-full flex-col rounded-2xl border border-border bg-card p-6 transition-colors hover:border-primary/60 hover:bg-card/80">
      {style === "statistic" ? <StatisticCardBody card={c} /> : <StandardCardBody card={c} />}
    </div>
  );
  const linkClass =
    "block h-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background rounded-2xl";
  return (
    <motion.li
      initial={{ opacity: 0, y: 12 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.2 }}
      transition={{ duration: 0.35, delay: Math.min(index * 0.04, 0.3) }}
    >
      {c.url ? (
        isExternalHref(c.url) ? (
          <a href={c.url} target="_blank" rel="noopener noreferrer" className={linkClass}>
            {inner}
          </a>
        ) : (
          <Link href={c.url} className={linkClass}>
            {inner}
          </Link>
        )
      ) : (
        inner
      )}
    </motion.li>
  );
}
