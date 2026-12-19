import { Link } from "wouter";
import { ArrowRight } from "lucide-react";
import type { LandingPageCTA } from "@/lib/api-landing-pages";
import { isHashOnly } from "@/lib/section-anchor";

// Shared CTA button for landing-page blocks. `tone` picks the secondary
// style for the surface it sits on; the primary style is the same everywhere.

export function isExternalHref(href: string): boolean {
  return /^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("//");
}

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#B57BFF]";

export function LandingCta({
  cta,
  tone = "dark",
}: {
  cta: LandingPageCTA;
  tone?: "dark" | "light";
}) {
  const isPrimary = (cta.variant ?? "primary") === "primary";
  const ringOffset = tone === "dark" ? "focus-visible:ring-offset-[#0B0B1A]" : "focus-visible:ring-offset-background";
  const cls = isPrimary
    ? `inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md bg-primary px-6 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 ${FOCUS} ${ringOffset}`
    : tone === "dark"
      ? `inline-flex min-h-11 items-center justify-center rounded-md border border-white/30 bg-white/5 px-6 py-2 text-sm font-medium text-white hover:bg-white/10 ${FOCUS} ${ringOffset}`
      : `inline-flex min-h-11 items-center justify-center rounded-md border border-primary/50 px-6 py-2 text-sm font-medium text-foreground hover:bg-primary/10 ${FOCUS} ${ringOffset}`;
  const content = (
    <>
      {cta.label}
      {isPrimary && <ArrowRight className="h-4 w-4" aria-hidden />}
    </>
  );
  if (isExternalHref(cta.href)) {
    return (
      <a href={cta.href} target="_blank" rel="noopener noreferrer" className={cls}>
        {content}
      </a>
    );
  }
  if (isHashOnly(cta.href)) {
    return (
      <a href={cta.href} className={cls}>
        {content}
      </a>
    );
  }
  return (
    <Link href={cta.href} className={cls}>
      {content}
    </Link>
  );
}
