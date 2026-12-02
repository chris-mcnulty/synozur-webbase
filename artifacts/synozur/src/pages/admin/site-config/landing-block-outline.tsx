import { useState } from "react";
import { AlertTriangle, ArrowDown, ArrowUp, GripVertical, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { LandingPageBlock } from "@/lib/api-landing-pages";
import { blockProblems } from "@/lib/landing-block-validation";

// Compact "zoomed out" view of a landing page's sections: one row per block
// with drag-to-reorder (plus keyboard-accessible up/down buttons) and a jump
// link back into the full editor. Long pages become a single screen.

export function blockSummary(block: LandingPageBlock): string {
  const fields = block as unknown as Record<string, unknown>;
  for (const key of ["heading", "title", "eyebrow"]) {
    const v = fields[key];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  if (block.type === "image" || block.type === "imageDivider") {
    const img = block.type === "image" ? block : block.image;
    return (img.alt ?? "").trim() || img.url;
  }
  return "";
}

export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item as T);
  return next;
}

export function BlockOutline({
  blocks,
  keys,
  labelFor,
  disabled,
  onMove,
  onEdit,
  onToggleHidden,
}: {
  blocks: LandingPageBlock[];
  keys: string[];
  labelFor: (block: LandingPageBlock) => string;
  disabled: boolean;
  onMove: (from: number, to: number) => void;
  onEdit: (index: number) => void;
  onToggleHidden: (index: number) => void;
}) {
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);

  const reset = () => {
    setDragFrom(null);
    setDropAt(null);
  };

  return (
    <ol className="divide-y divide-border rounded-lg border border-border" data-testid="block-outline">
      {blocks.map((block, i) => {
        const problems = blockProblems(block);
        const summary = blockSummary(block);
        const isTarget = dropAt === i && dragFrom !== null && dragFrom !== i;
        return (
          <li
            key={keys[i] ?? i}
            draggable={!disabled}
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("text/plain", String(i));
              setDragFrom(i);
            }}
            onDragOver={(e) => {
              if (dragFrom === null) return;
              e.preventDefault();
              if (dropAt !== i) setDropAt(i);
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (dragFrom !== null) onMove(dragFrom, i);
              reset();
            }}
            onDragEnd={reset}
            className={`flex items-center gap-2 bg-card/50 px-2 py-1.5 text-sm ${
              dragFrom === i ? "opacity-40" : ""
            } ${isTarget ? (dragFrom! < i ? "border-b-2 border-b-primary" : "border-t-2 border-t-primary") : ""}`}
            data-testid={`outline-row-${i}`}
          >
            <GripVertical
              className={`h-4 w-4 shrink-0 text-muted-foreground ${disabled ? "opacity-30" : "cursor-grab"}`}
              aria-hidden
            />
            <span className="w-7 shrink-0 font-mono text-xs text-muted-foreground">#{i + 1}</span>
            <span className="w-40 shrink-0 truncate font-medium">{labelFor(block)}</span>
            {block.hidden && <span className="text-xs font-medium text-muted-foreground">Hidden</span>}
            <span className="min-w-0 flex-1 truncate text-muted-foreground" title={summary}>
              {summary || "—"}
            </span>
            {problems.length > 0 && (
              <AlertTriangle
                className="h-4 w-4 shrink-0 text-destructive"
                aria-label={`Needs attention: ${problems.join("; ")}`}
              />
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={() => onMove(i, i - 1)}
              disabled={disabled || i === 0}
              aria-label={`Move section ${i + 1} up`}
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={() => onMove(i, i + 1)}
              disabled={disabled || i === blocks.length - 1}
              aria-label={`Move section ${i + 1} down`}
            >
              <ArrowDown className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7"
              onClick={() => onToggleHidden(i)}
              disabled={disabled}
              aria-label={`${block.hidden ? "Show" : "Hide"} section ${i + 1}`}
              aria-pressed={Boolean(block.hidden)}
              data-testid={`outline-visibility-${i}`}
            >
              {block.hidden ? "Show" : "Hide"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7"
              onClick={() => onEdit(i)}
              data-testid={`outline-edit-${i}`}
            >
              <Pencil className="mr-1 h-3.5 w-3.5" />
              Edit
            </Button>
          </li>
        );
      })}
    </ol>
  );
}
