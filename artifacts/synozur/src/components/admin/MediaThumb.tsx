import { useEffect, useState } from "react";
import { FileText, FileVideo, ImageOff } from "lucide-react";
import { fileTypeLabel } from "@/lib/media-labels";

const RETRY_DELAY_MS = 1500;

function withRetryParam(src: string): string {
  const hashIdx = src.indexOf("#");
  const base = hashIdx >= 0 ? src.slice(0, hashIdx) : src;
  const hash = hashIdx >= 0 ? src.slice(hashIdx) : "";
  return `${base}${base.includes("?") ? "&" : "?"}retry=1${hash}`;
}

/**
 * Image tile that retries a failed thumbnail once after a short delay and,
 * if it still fails, shows a neutral placeholder with the item's name
 * instead of the browser's broken-image box.
 */
export function MediaImageThumb({
  src,
  name,
  className = "h-full w-full object-cover",
}: {
  src: string;
  name: string;
  className?: string;
}) {
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setAttempt(0);
    setFailed(false);
  }, [src]);

  useEffect(() => {
    if (attempt !== 1) return;
    const t = setTimeout(() => setAttempt(2), RETRY_DELAY_MS);
    return () => clearTimeout(t);
  }, [attempt]);

  if (failed || !src) {
    return (
      <div
        className="flex h-full w-full flex-col items-center justify-center gap-1 bg-muted p-2 text-center text-muted-foreground"
        data-testid="media-thumb-fallback"
      >
        <ImageOff className="h-5 w-5 shrink-0" aria-hidden />
        <span className="line-clamp-2 break-words text-[10px] leading-tight">{name}</span>
      </div>
    );
  }
  // attempt 1 = waiting to retry: keep a neutral box rather than the broken icon.
  if (attempt === 1) return <div className="h-full w-full animate-pulse bg-muted" />;
  return (
    <img
      key={attempt}
      src={attempt === 2 ? withRetryParam(src) : src}
      alt={name}
      loading="lazy"
      decoding="async"
      className={className}
      onError={() => {
        if (attempt === 0) setAttempt(1);
        else setFailed(true);
      }}
    />
  );
}

/** Document / video tile: file-type icon, type label and the real name. */
export function MediaFileThumb({
  name,
  mime,
  originalName,
}: {
  name: string;
  mime?: string | null;
  originalName?: string | null;
}) {
  const isVideo = (mime ?? "").startsWith("video/");
  const Icon = isVideo ? FileVideo : FileText;
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-muted p-2 text-center text-muted-foreground">
      <Icon className="h-7 w-7 shrink-0" aria-hidden />
      <span className="rounded bg-background/80 px-1 text-[9px] font-semibold tracking-wide">
        {fileTypeLabel({ mime, originalName })}
      </span>
      <span className="line-clamp-2 break-words text-[10px] leading-tight text-foreground/80">
        {name}
      </span>
    </div>
  );
}
