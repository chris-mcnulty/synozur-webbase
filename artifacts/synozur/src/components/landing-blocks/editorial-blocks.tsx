import { Fragment } from "react";
import { ArrowDown, ArrowRight, ArrowUp } from "lucide-react";
import { sanitizeHtml } from "@/components/rich-text";
import { sectionId } from "@/lib/section-anchor";
import type {
  GovernanceDiagramBlock,
  ImageDividerBlock,
  MediaTextBlock,
  MethodJourneyBlock,
  RolesEcosystemBlock,
  SplitHeroBlock,
} from "@/lib/api-landing-pages";
import { LandingCta } from "./landing-cta";
import { ResponsivePicture } from "./responsive-picture";

// Editorial landing-page blocks: split hero, media + text, the two diagram
// blocks, a method journey and an image divider. Every label in the
// diagrams comes from the block payload so editors can change wording in
// Admin without a code release. Brand: #810FFB primary, #E60CB3 accent.
// No entrance animation is used, so reduced-motion users get the same page;
// hover transitions are wrapped in `motion-safe:`.

const EYEBROW = "mb-3 text-sm font-semibold uppercase tracking-[0.14em]";

function Eyebrow({ text, dark }: { text?: string | null; dark?: boolean }) {
  if (!text) return null;
  return <p className={`${EYEBROW} ${dark ? "text-[#D9B8FF]" : "text-[#6A0BD1] dark:text-[#C9A2FF]"}`}>{text}</p>;
}

// ─── Split hero ─────────────────────────────────────────────────────────────

export function SplitHeroSection(block: SplitHeroBlock) {
  return (
    <section className="relative overflow-hidden bg-[#0B0B1A] text-white">
      {/* Full-width glow that fades out toward the photo, so there is no
          hard edge (a half-width panel read as a stray box behind the text). */}
      <div
        className="pointer-events-none absolute inset-0 nebula-gradient opacity-[0.14] [mask-image:linear-gradient(to_bottom,black_55%,transparent)] lg:[mask-image:linear-gradient(to_right,black_25%,transparent_70%)]"
        aria-hidden
      />
      <div className="container relative z-10 mx-auto max-w-7xl px-4 pb-12 pt-28 md:pt-32 lg:pb-20 lg:pt-40">
        <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-14">
          <div className="min-w-0">
            <Eyebrow text={block.eyebrow} dark />
            <h1 className="text-4xl font-bold leading-[1.08] tracking-tight sm:text-5xl xl:text-6xl">
              {block.title}
            </h1>
            {block.subtitle && (
              <p className="mt-6 max-w-xl text-lg leading-relaxed text-zinc-200 md:text-xl">
                {block.subtitle}
              </p>
            )}
            {block.buttons.length > 0 && (
              <div className="mt-8 flex flex-wrap gap-3">
                {block.buttons.map((b, i) => (
                  <LandingCta key={i} cta={b} tone="dark" />
                ))}
              </div>
            )}
          </div>
          <ResponsivePicture
            image={block.image}
            priority
            sizes="(min-width: 1280px) 680px, (min-width: 1024px) 50vw, 100vw"
            className="block overflow-hidden rounded-2xl bg-[#1A1530] ring-1 ring-white/10"
            imgClassName="block aspect-[3/2] h-auto w-full object-cover lg:aspect-square xl:aspect-[5/4]"
          />
        </div>
      </div>
    </section>
  );
}

// ─── Media + text ───────────────────────────────────────────────────────────

const MEDIA_THEME = {
  dark: "bg-[#0B0B1A] text-white",
  light: "bg-background text-foreground",
  tint: "bg-[#F7F1FF] text-[#1E1430] dark:bg-[#151026] dark:text-zinc-100",
} as const;

export function MediaTextSection(block: MediaTextBlock) {
  const theme = block.theme ?? "light";
  const dark = theme === "dark";
  const imageLeft = block.imageSide === "left";
  return (
    <section id={sectionId(block.heading)} className={`scroll-mt-28 py-16 md:py-24 ${MEDIA_THEME[theme]}`}>
      <div className="container mx-auto max-w-6xl px-4">
        <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
          <div className={`min-w-0 ${imageLeft ? "lg:order-2" : ""}`}>
            <Eyebrow text={block.eyebrow} dark={dark} />
            <h2 className="text-3xl font-bold tracking-tight md:text-4xl">{block.heading}</h2>
            <div
              className={`prose mt-6 max-w-none md:prose-lg ${dark ? "prose-invert" : "dark:prose-invert"} prose-li:my-1`}
              dangerouslySetInnerHTML={{ __html: sanitizeHtml(block.bodyHtml) }}
            />
            {block.buttons && block.buttons.length > 0 && (
              <div className="mt-8 flex flex-wrap gap-3">
                {block.buttons.map((b, i) => (
                  <LandingCta key={i} cta={b} tone={dark ? "dark" : "light"} />
                ))}
              </div>
            )}
          </div>
          <ResponsivePicture
            image={block.image}
            sizes="(min-width: 1152px) 560px, (min-width: 1024px) 50vw, 100vw"
            className={`block overflow-hidden rounded-2xl ${imageLeft ? "lg:order-1" : ""}`}
            imgClassName="block aspect-[3/2] h-auto w-full object-cover"
          />
        </div>
      </div>
    </section>
  );
}

// ─── Governance diagram ─────────────────────────────────────────────────────

const LAV_BOX = "bg-[#F1E6FE] text-[#4B087F] dark:bg-[#2A1A47] dark:text-[#EBDDFF]";
const ACCENT = "#E60CB3";
const PRIMARY = "#810FFB";

export function GovernanceDiagramSection(block: GovernanceDiagramBlock) {
  const id = sectionId(block.heading);
  const n = block.steps.length;
  // Steps share width equally with a fixed 2.5rem arrow gap between them, so
  // the centre of the first/last step is this far in from each edge; the
  // desktop feedback loop runs between those two centres.
  const loopInset = `calc((100% - ${(n - 1) * 2.5}rem) / ${2 * n})`;
  const guardLabel = block.guardrailsLabel?.trim() || "Applies throughout";
  return (
    <section id={id} className="scroll-mt-28 bg-[#FCF9FF] py-16 text-[#1E1430] dark:bg-[#100C1D] dark:text-zinc-100 md:py-24">
      <div className="container mx-auto max-w-6xl px-4">
        <div className="max-w-3xl">
          <Eyebrow text={block.eyebrow} />
          <h2 id={id ? `${id}-title` : undefined} className="text-3xl font-bold tracking-tight md:text-4xl">
            {block.heading}
          </h2>
          {block.intro && <p className="mt-4 text-lg leading-relaxed text-[#3B2D52] dark:text-zinc-300">{block.intro}</p>}
        </div>

        <figure
          className="mt-10 rounded-2xl border border-[#DCC6F5] bg-white p-4 shadow-sm dark:border-[#3A2860] dark:bg-[#171126] sm:p-6 lg:p-8"
          aria-labelledby={id ? `${id}-title` : undefined}
        >
          {/* Guardrails — persistent across the whole flow */}
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-[#5B3F86] dark:text-[#C9A2FF]">{guardLabel}</p>
            <ul className="grid grid-cols-2 gap-2 lg:grid-cols-4" aria-label={guardLabel}>
              {block.guardrails.map((g, i) => (
                <li key={i} className="flex min-h-11 items-center justify-center rounded-md bg-[#810FFB] px-3 py-2 text-center text-sm font-semibold text-white md:text-base">
                  {g}
                </li>
              ))}
            </ul>
          </div>

          {/* Inputs → steps, with feedback loop */}
          <div className="mt-6 grid gap-3 lg:mt-8 lg:grid-cols-[11.5rem_2.5rem_minmax(0,1fr)] lg:gap-0">
            <ul className="grid grid-cols-2 gap-2 lg:grid-cols-1 lg:gap-3" aria-label="Shared inputs">
              {block.inputs.map((input, i) => (
                <li key={i} className={`flex min-h-16 items-center justify-center rounded-md px-3 py-3 text-center text-sm font-bold md:text-base ${LAV_BOX}`}>
                  {input}
                </li>
              ))}
            </ul>

            {/* Connector: down arrow on mobile, bracket + arrow on desktop */}
            <div className="relative flex justify-center lg:block" aria-hidden>
              <ArrowDown className="h-6 w-6 lg:hidden" style={{ color: PRIMARY }} />
              <span className="absolute left-0 top-1/4 hidden h-1/2 w-1/2 rounded-r-sm border-y-2 border-r-2 lg:block" style={{ borderColor: PRIMARY }} />
              <span className="absolute left-1/2 right-1 top-1/2 hidden h-0.5 -translate-y-1/2 lg:block" style={{ background: PRIMARY }} />
              <span className="absolute right-0 top-1/2 hidden -translate-y-1/2 border-y-[6px] border-l-[8px] border-y-transparent lg:block" style={{ borderLeftColor: PRIMARY }} />
            </div>

            <div className="relative pl-9 lg:pl-0">
              <ol className="flex flex-col lg:h-full lg:flex-row lg:items-stretch" aria-label="Decision flow">
                {block.steps.map((step, i) => (
                  <Fragment key={i}>
                    {i > 0 && (
                      <li aria-hidden className="flex h-8 shrink-0 items-center justify-center lg:h-auto lg:w-10">
                        <ArrowDown className="h-5 w-5 lg:hidden" style={{ color: PRIMARY }} />
                        <ArrowRight className="hidden h-5 w-5 lg:block" style={{ color: PRIMARY }} />
                      </li>
                    )}
                    <li
                      className={`flex min-h-16 flex-1 basis-0 flex-col items-center justify-center rounded-md px-3 py-3 text-center ${
                        i === 0 ? "bg-[#810FFB] text-white" : LAV_BOX
                      }`}
                    >
                      <span className="text-sm font-bold md:text-base">{step.title}</span>
                      {step.description && (
                        <span className={`mt-1 text-xs md:text-sm ${i === 0 ? "text-white/90" : "opacity-90"}`}>{step.description}</span>
                      )}
                    </li>
                  </Fragment>
                ))}
              </ol>

              {/* Mobile loop: rail on the left running from the last step back up to the first */}
              <span aria-hidden className="absolute bottom-8 left-3 top-8 w-[3px] rounded lg:hidden" style={{ background: ACCENT }} />
              <span aria-hidden className="absolute bottom-8 left-3 h-[3px] w-5 rounded lg:hidden" style={{ background: ACCENT }} />
              <span aria-hidden className="absolute left-3 top-8 h-[3px] w-5 rounded lg:hidden" style={{ background: ACCENT }} />
              <ArrowRight aria-hidden className="absolute left-[18px] top-[1.45rem] h-4 w-4 lg:hidden" style={{ color: ACCENT }} strokeWidth={3} />
            </div>

            {/* Row 2 (desktop): U-shaped loop from the last step back to the first, then its label */}
            <div className="lg:col-start-3">
              <div aria-hidden className="relative hidden h-8 lg:block" style={{ marginLeft: loopInset, marginRight: loopInset }}>
                <span className="absolute inset-x-0 bottom-0 top-1 rounded-b-lg border-[3px] border-t-0" style={{ borderColor: ACCENT }} />
                <span className="absolute -left-[6.5px] -top-1.5 border-x-[8px] border-b-[10px] border-x-transparent" style={{ borderBottomColor: ACCENT }} />
              </div>
              <p className="mt-3 flex items-start gap-2 text-sm font-medium text-[#4B087F] dark:text-[#EBDDFF] md:text-base lg:justify-center">
                <span aria-hidden className="mt-0.5 inline-block h-4 w-4 shrink-0 rounded-full border-[3px]" style={{ borderColor: ACCENT }} />
                {block.feedbackLabel}
              </p>
            </div>
          </div>

          <figcaption className="mt-6 border-t border-[#E7D9F8] pt-4 text-sm text-[#3B2D52] dark:border-[#3A2860] dark:text-zinc-300">
            {block.caption}
          </figcaption>
        </figure>
      </div>
    </section>
  );
}

// ─── Roles ecosystem ────────────────────────────────────────────────────────

// Positions on a 6-column × 3-row grid (each role spans 2 columns). Centre
// occupies columns 3–4 of row 2. Balanced layouts for 3–6 roles.
const ROLE_LAYOUTS: Record<number, [number, number][]> = {
  3: [[3, 1], [2, 3], [4, 3]],
  4: [[3, 1], [1, 2], [5, 2], [3, 3]],
  5: [[3, 1], [1, 2], [5, 2], [2, 3], [4, 3]],
  6: [[2, 1], [4, 1], [1, 2], [5, 2], [2, 3], [4, 3]],
};

export function RolesEcosystemSection(block: RolesEcosystemBlock) {
  const id = sectionId(block.heading);
  const layout = ROLE_LAYOUTS[block.roles.length] ?? ROLE_LAYOUTS[5]!;
  return (
    <section id={id} className="scroll-mt-28 bg-background py-16 md:py-24">
      <div className="container mx-auto max-w-6xl px-4">
        <div className="max-w-3xl">
          <Eyebrow text={block.eyebrow} />
          <h2 id={id ? `${id}-title` : undefined} className="text-3xl font-bold tracking-tight md:text-4xl">
            {block.heading}
          </h2>
          {block.intro && <p className="mt-4 text-lg leading-relaxed text-muted-foreground">{block.intro}</p>}
        </div>

        <figure className="mt-10" aria-labelledby={id ? `${id}-title` : undefined}>
          <div className="relative lg:grid lg:grid-cols-6 lg:grid-rows-3 lg:gap-x-6 lg:gap-y-10">
            {/* Desktop connectors — undirected lines from the centre, no hierarchy */}
            <svg
              aria-hidden
              className="pointer-events-none absolute inset-0 hidden h-full w-full lg:block"
              viewBox="0 0 600 300"
              preserveAspectRatio="none"
            >
              {layout.slice(0, block.roles.length).map(([c, r], i) => (
                <line
                  key={i}
                  x1={300}
                  y1={150}
                  x2={c * 100}
                  y2={(2 * r - 1) * 50}
                  stroke={PRIMARY}
                  strokeWidth={2}
                  vectorEffect="non-scaling-stroke"
                />
              ))}
            </svg>

            <div className="relative z-10 rounded-xl bg-[#810FFB] px-5 py-5 text-center text-white lg:col-start-3 lg:col-end-5 lg:row-start-2 lg:flex lg:flex-col lg:items-center lg:justify-center">
              <p className="text-2xl font-bold leading-tight md:text-3xl">{block.centerLabel}</p>
              {block.centerDescription && <p className="mt-2 text-sm text-white/90 md:text-base">{block.centerDescription}</p>}
            </div>

            <ul
              role="list"
              aria-label={`Roles connected to ${block.centerLabel}`}
              className="relative ml-4 mt-0 space-y-3 border-l-2 border-[#810FFB] pl-5 pt-4 lg:contents"
            >
              {block.roles.map((role, i) => {
                const [c, r] = layout[i] ?? [1, 1];
                return (
                  <li
                    key={i}
                    className="relative z-10 rounded-xl bg-[#F1E6FE] px-5 py-4 text-center dark:bg-[#2A1A47] lg:flex lg:flex-col lg:justify-center"
                    style={{ gridColumn: `${c} / span 2`, gridRow: r }}
                  >
                    <span aria-hidden className="absolute -left-5 top-1/2 h-0.5 w-5 bg-[#810FFB] lg:hidden" />
                    <p className="text-lg font-bold text-[#4B087F] dark:text-[#EBDDFF]">{role.title}</p>
                    {role.description && <p className="mt-1 text-sm text-[#30213D] dark:text-zinc-300 md:text-base">{role.description}</p>}
                  </li>
                );
              })}
            </ul>
          </div>
          <figcaption className="mt-8 text-sm text-muted-foreground">{block.caption}</figcaption>
        </figure>
      </div>
    </section>
  );
}

// ─── Method journey ─────────────────────────────────────────────────────────

export function MethodJourneySection(block: MethodJourneyBlock) {
  const dark = (block.theme ?? "dark") === "dark";
  const id = sectionId(block.heading);
  return (
    <section
      id={id}
      className={`scroll-mt-28 py-16 md:py-24 ${dark ? "relative overflow-hidden bg-[#0B0B1A] text-white" : "bg-background"}`}
    >
      {dark && <div className="pointer-events-none absolute inset-0 nebula-gradient opacity-[0.08]" aria-hidden />}
      <div className="container relative mx-auto max-w-6xl px-4">
        <div className="max-w-3xl">
          <Eyebrow text={block.eyebrow} dark={dark} />
          <h2 className="text-3xl font-bold tracking-tight md:text-4xl">{block.heading}</h2>
          {block.intro && <p className={`mt-4 text-lg ${dark ? "text-zinc-300" : "text-muted-foreground"}`}>{block.intro}</p>}
        </div>
        <ol className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-4 lg:gap-0">
          {block.steps.map((step, i) => (
            <li key={i} className="relative flex lg:pr-8">
              <div
                className={`flex w-full flex-col rounded-xl border p-5 ${
                  dark ? "border-white/15 bg-white/[0.04]" : "border-border bg-card"
                }`}
              >
                <div className="flex items-baseline gap-3">
                  <span className={`font-mono text-xs ${dark ? "text-[#D9B8FF]" : "text-[#6A0BD1] dark:text-[#C9A2FF]"}`}>
                    {step.code ?? String(i + 1).padStart(2, "0")}
                  </span>
                  <h3 className="text-xl font-bold uppercase tracking-[0.08em]">{step.title}</h3>
                </div>
                {step.description && (
                  <p className={`mt-3 text-sm leading-relaxed md:text-[0.95rem] ${dark ? "text-zinc-300" : "text-muted-foreground"}`}>
                    {step.description}
                  </p>
                )}
              </div>
              {i < block.steps.length - 1 && (
                <ArrowRight
                  aria-hidden
                  className="absolute right-1.5 top-1/2 hidden h-5 w-5 -translate-y-1/2 text-[#B57BFF] lg:block"
                />
              )}
            </li>
          ))}
        </ol>
        {block.throughline && (
          <p
            className={`mt-6 flex items-center gap-3 rounded-lg px-4 py-3 text-sm font-medium md:text-base lg:mr-8 ${
              dark ? "bg-white/[0.06] text-white" : "bg-[#F1E6FE] text-[#4B087F] dark:bg-[#2A1A47] dark:text-[#EBDDFF]"
            }`}
          >
            <span aria-hidden className="h-1 w-8 shrink-0 rounded-full" style={{ background: `linear-gradient(90deg, ${PRIMARY}, ${ACCENT})` }} />
            {block.throughline}
          </p>
        )}
      </div>
    </section>
  );
}

// ─── Image divider ──────────────────────────────────────────────────────────

const DIVIDER_HEIGHT = {
  sm: "h-32 md:h-44",
  md: "h-40 md:h-60",
  lg: "h-56 md:h-80",
} as const;

export function ImageDividerSection(block: ImageDividerBlock) {
  const decorative = !block.image.alt.trim();
  return (
    <figure className="m-0 bg-background">
      <ResponsivePicture
        image={block.image}
        decorative={decorative}
        sizes="100vw"
        className="block"
        imgClassName={`block w-full object-cover ${DIVIDER_HEIGHT[block.height ?? "md"]}`}
      />
      {block.caption && (
        <figcaption className="container mx-auto max-w-6xl px-4 pt-2 text-xs text-muted-foreground">{block.caption}</figcaption>
      )}
    </figure>
  );
}
