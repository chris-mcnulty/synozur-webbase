import { useState } from "react";
import { Link } from "wouter";
import { Pause, Play } from "lucide-react";
import { type LogoEntry } from "@/data/logos";
import { useReducedMotion } from "@/hooks/use-reduced-motion";

type LogoRotatorProps = {
  logos: LogoEntry[];
  speedSeconds?: number;
};

function isExternalHref(href: string): boolean {
  return /^https?:\/\//i.test(href);
}

function LogoTile({
  entry,
  ariaHidden = false,
}: {
  entry: LogoEntry;
  ariaHidden?: boolean;
}) {
  const img = (
    <img
      src={entry.src}
      alt={ariaHidden ? "" : `${entry.name} logo`}
      loading="lazy"
      className="max-h-10 md:max-h-12 max-w-full w-auto h-auto object-contain"
    />
  );

  // Decorative duplicate track: never interactive, never focusable, always hidden
  // from the accessibility tree.
  if (ariaHidden || !entry.href) {
    return (
      <div
        className="flex-shrink-0 mx-6 md:mx-8 flex items-center justify-center w-[160px] md:w-[180px] h-[80px] md:h-[96px]"
        aria-hidden={ariaHidden || undefined}
      >
        {img}
      </div>
    );
  }

  const linkClassName =
    "flex-shrink-0 mx-6 md:mx-8 flex items-center justify-center w-[160px] md:w-[180px] h-[80px] md:h-[96px] rounded-lg transition-opacity hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background";

  if (isExternalHref(entry.href)) {
    return (
      <a
        href={entry.href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`${entry.name} — read case study`}
        className={linkClassName}
      >
        {img}
      </a>
    );
  }

  return (
    <Link
      href={entry.href}
      aria-label={`${entry.name} — read case study`}
      className={linkClassName}
    >
      {img}
    </Link>
  );
}

export function LogoRotator({ logos, speedSeconds = 40 }: LogoRotatorProps) {
  const [paused, setPaused] = useState(false);
  const reducedMotion = useReducedMotion();

  if (logos.length === 0) return null;

  return (
    <div className="w-full" data-testid="logo-rotator">
      <div
        className="logo-rotator group relative w-full overflow-hidden"
        aria-label="Client logos"
        role="region"
        data-paused={paused ? "true" : "false"}
        style={
          {
            ["--logo-rotator-duration" as string]: `${speedSeconds}s`,
            maskImage:
              "linear-gradient(to right, transparent, black 6%, black 94%, transparent)",
            WebkitMaskImage:
              "linear-gradient(to right, transparent, black 6%, black 94%, transparent)",
          } as React.CSSProperties
        }
      >
        <div className="logo-rotator-track flex w-max items-center py-2">
          <div className="flex items-center">
            {logos.map((logo) => (
              <LogoTile key={`a-${logo.name}`} entry={logo} />
            ))}
          </div>
          <div className="flex items-center" aria-hidden="true">
            {logos.map((logo) => (
              <LogoTile key={`b-${logo.name}`} entry={logo} ariaHidden />
            ))}
          </div>
        </div>
      </div>

      {!reducedMotion && (
        <div className="mt-3 flex justify-center">
          <button
            type="button"
            onClick={() => setPaused((prev) => !prev)}
            aria-pressed={paused}
            aria-label={
              paused ? "Resume client logo marquee" : "Pause client logo marquee"
            }
            data-testid="logo-rotator-toggle"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-2 rounded-full border border-border/80 bg-card/90 px-4 py-2 text-xs font-medium text-foreground shadow-sm transition-colors hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            {paused ? (
              <>
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Resume</span>
              </>
            ) : (
              <>
                <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Pause</span>
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
}
