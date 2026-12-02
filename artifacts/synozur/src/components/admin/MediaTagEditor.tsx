import { useState } from "react";
import { X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { parseTagInput } from "@/lib/media-labels";

/**
 * Chip list + input for media tags. Enter or comma adds; × removes.
 * Calls `onChange` with the full next list so callers can save it.
 */
export function MediaTagEditor({
  tags,
  onChange,
  disabled,
  compact,
  testIdPrefix = "media-tag",
}: {
  tags: readonly string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
  compact?: boolean;
  testIdPrefix?: string;
}) {
  const [draft, setDraft] = useState("");

  const commit = () => {
    if (!draft.trim()) return;
    const next = parseTagInput(draft, tags);
    setDraft("");
    if (next.length !== tags.length) onChange(next);
  };

  const chip = compact ? "text-[10px] px-1.5 py-0" : "text-xs px-2 py-0.5";
  return (
    <div className="flex flex-wrap items-center gap-1">
      {tags.map((tag) => (
        <span
          key={tag}
          className={`inline-flex items-center gap-0.5 rounded-full border border-border bg-muted ${chip}`}
          data-testid={`${testIdPrefix}-chip`}
        >
          {tag}
          {!disabled && (
            <button
              type="button"
              className="rounded-full hover:text-destructive"
              aria-label={`Remove tag ${tag}`}
              onClick={() => onChange(tags.filter((t) => t !== tag))}
              data-testid={`${testIdPrefix}-remove-${tag}`}
            >
              <X className={compact ? "h-2.5 w-2.5" : "h-3 w-3"} />
            </button>
          )}
        </span>
      ))}
      {!disabled && (
        <Input
          value={draft}
          onChange={(e) => {
            const v = e.target.value;
            if (v.includes(",")) {
              const next = parseTagInput(v, tags);
              setDraft("");
              if (next.length !== tags.length) onChange(next);
            } else setDraft(v);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
            }
          }}
          onBlur={commit}
          placeholder={tags.length ? "Add tag…" : "Add tags (Enter or comma)…"}
          className={compact ? "h-6 min-w-[5rem] flex-1 text-[10px] px-1.5" : "h-8 min-w-[8rem] flex-1 text-xs"}
          data-testid={`${testIdPrefix}-input`}
        />
      )}
    </div>
  );
}
