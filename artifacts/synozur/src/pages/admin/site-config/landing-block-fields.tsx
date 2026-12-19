import { useState } from "react";
import { ArrowDown, ArrowUp, Image as ImageIcon, Plus, Trash2 } from "lucide-react";
import { MediaPickerModal, mediaUrl } from "@/components/admin/MediaPickerModal";
import type { MediaItem } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { focalPosition } from "@/components/landing-blocks/responsive-picture";
import type {
  DiagramStep,
  GovernanceDiagramBlock,
  ImageDividerBlock,
  LandingPageBlock,
  LandingPageBlockImage,
  LandingPageCTA,
  MediaTextBlock,
  MethodJourneyBlock,
  RolesEcosystemBlock,
  SplitHeroBlock,
} from "@/lib/api-landing-pages";

// Admin subforms for the editorial landing-page blocks (split hero, media +
// text, diagrams, method journey, image divider). Follows the same
// per-type subform pattern as the original blocks in landing-page-edit.tsx.

type OnChange = (next: LandingPageBlock) => void;

export function FormField({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1">
      <Label className="text-xs uppercase tracking-wide text-muted-foreground">{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function FieldRow({ children }: { children: React.ReactNode }) {
  return <div className="grid gap-3 sm:grid-cols-2">{children}</div>;
}

function moveItem<T>(list: T[], i: number, dir: -1 | 1): T[] {
  const j = i + dir;
  if (j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j]!, next[i]!];
  return next;
}

function ItemControls({
  label,
  index,
  total,
  disabled,
  onMove,
  onRemove,
}: {
  label: string;
  index: number;
  total: number;
  disabled: boolean;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
}) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-xs text-muted-foreground">
        {label} {index + 1}
      </span>
      <div className="flex items-center">
        <Button type="button" variant="ghost" size="icon" onClick={() => onMove(-1)} disabled={disabled || index === 0} aria-label={`Move ${label.toLowerCase()} ${index + 1} up`}>
          <ArrowUp className="h-3 w-3" />
        </Button>
        <Button type="button" variant="ghost" size="icon" onClick={() => onMove(1)} disabled={disabled || index === total - 1} aria-label={`Move ${label.toLowerCase()} ${index + 1} down`}>
          <ArrowDown className="h-3 w-3" />
        </Button>
        <Button type="button" variant="ghost" size="icon" onClick={onRemove} disabled={disabled} aria-label={`Remove ${label.toLowerCase()} ${index + 1}`}>
          <Trash2 className="h-3 w-3 text-destructive" />
        </Button>
      </div>
    </div>
  );
}

// ─── Shared pieces ──────────────────────────────────────────────────────────

const parseFocal = (v: string): number | null => {
  if (v.trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : null;
};

export function ImageFields({
  label,
  image,
  disabled,
  altHint,
  onChange,
}: {
  label: string;
  image: LandingPageBlockImage;
  disabled: boolean;
  altHint?: string;
  onChange: (next: LandingPageBlockImage) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-3 rounded border border-border bg-background p-3">
      <FormField
        label={label}
        hint="Bundled photos under /images/… are served as responsive AVIF/WebP/JPEG automatically."
      >
        <div className="flex items-center gap-2">
          <Input
            value={image.url}
            onChange={(e) => onChange({ ...image, url: e.target.value })}
            placeholder="/images/… or https://…"
            disabled={disabled}
            className="flex-1 font-mono text-xs"
          />
          <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)} disabled={disabled}>
            <ImageIcon className="mr-1.5 h-4 w-4" />
            {image.url ? "Change" : "Pick image"}
          </Button>
        </div>
        {image.url && (
          <img
            src={image.url}
            alt=""
            className="mt-1 h-32 w-full rounded border border-border object-cover"
            style={{ objectPosition: focalPosition(image) }}
          />
        )}
      </FormField>
      <FormField label="Alt text" hint={altHint}>
        <Input value={image.alt} onChange={(e) => onChange({ ...image, alt: e.target.value })} disabled={disabled} />
      </FormField>
      <FieldRow>
        <FormField label="Focal point X (%)" hint="0 = left, 100 = right">
          <Input
            type="number"
            min={0}
            max={100}
            value={image.focalX ?? ""}
            onChange={(e) => onChange({ ...image, focalX: parseFocal(e.target.value) })}
            disabled={disabled}
          />
        </FormField>
        <FormField label="Focal point Y (%)" hint="0 = top, 100 = bottom">
          <Input
            type="number"
            min={0}
            max={100}
            value={image.focalY ?? ""}
            onChange={(e) => onChange({ ...image, focalY: parseFocal(e.target.value) })}
            disabled={disabled}
          />
        </FormField>
      </FieldRow>
      <MediaPickerModal
        open={open}
        onClose={() => setOpen(false)}
        onSelect={(item: MediaItem) => {
          onChange({ ...image, url: mediaUrl(item) });
          setOpen(false);
        }}
        title={`Pick ${label.toLowerCase()}`}
        kind="image"
      />
    </div>
  );
}

export function ButtonListFields({
  buttons,
  disabled,
  max,
  onChange,
}: {
  buttons: LandingPageCTA[];
  disabled: boolean;
  max?: number;
  onChange: (next: LandingPageCTA[]) => void;
}) {
  const update = (i: number, next: LandingPageCTA) => onChange(buttons.map((b, idx) => (idx === i ? next : b)));
  return (
    <div className="space-y-2">
      {buttons.map((b, i) => (
        <div key={i} className="space-y-2 rounded border border-border bg-background p-3">
          <ItemControls
            label="Button"
            index={i}
            total={buttons.length}
            disabled={disabled}
            onMove={(dir) => onChange(moveItem(buttons, i, dir))}
            onRemove={() => onChange(buttons.filter((_, idx) => idx !== i))}
          />
          <FieldRow>
            <FormField label="Label">
              <Input value={b.label} onChange={(e) => update(i, { ...b, label: e.target.value })} disabled={disabled} />
            </FormField>
            <FormField label="Variant">
              <Select
                value={b.variant ?? "primary"}
                onValueChange={(v) => update(i, { ...b, variant: v as "primary" | "secondary" })}
                disabled={disabled}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="primary">Primary</SelectItem>
                  <SelectItem value="secondary">Secondary</SelectItem>
                </SelectContent>
              </Select>
            </FormField>
          </FieldRow>
          <FormField label="Href">
            <Input
              value={b.href}
              onChange={(e) => update(i, { ...b, href: e.target.value })}
              placeholder="/path, #section or https://…"
              disabled={disabled}
            />
          </FormField>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => onChange([...buttons, { label: "Button", href: "/contact", variant: buttons.length ? "secondary" : "primary" }])}
        disabled={disabled || (max != null && buttons.length >= max)}
      >
        <Plus className="mr-1 h-3 w-3" /> Add button
      </Button>
    </div>
  );
}

function StringListFields({
  label,
  items,
  disabled,
  max,
  onChange,
}: {
  label: string;
  items: string[];
  disabled: boolean;
  max: number;
  onChange: (next: string[]) => void;
}) {
  return (
    <div className="space-y-2">
      {items.map((it, i) => (
        <div key={i} className="flex items-center gap-1">
          <Input
            aria-label={`${label} ${i + 1}`}
            value={it}
            onChange={(e) => onChange(items.map((x, idx) => (idx === i ? e.target.value : x)))}
            disabled={disabled}
          />
          <Button type="button" variant="ghost" size="icon" onClick={() => onChange(moveItem(items, i, -1))} disabled={disabled || i === 0} aria-label={`Move ${label.toLowerCase()} ${i + 1} up`}>
            <ArrowUp className="h-3 w-3" />
          </Button>
          <Button type="button" variant="ghost" size="icon" onClick={() => onChange(moveItem(items, i, 1))} disabled={disabled || i === items.length - 1} aria-label={`Move ${label.toLowerCase()} ${i + 1} down`}>
            <ArrowDown className="h-3 w-3" />
          </Button>
          <Button type="button" variant="ghost" size="icon" onClick={() => onChange(items.filter((_, idx) => idx !== i))} disabled={disabled} aria-label={`Remove ${label.toLowerCase()} ${i + 1}`}>
            <Trash2 className="h-3 w-3 text-destructive" />
          </Button>
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" onClick={() => onChange([...items, ""])} disabled={disabled || items.length >= max}>
        <Plus className="mr-1 h-3 w-3" /> Add {label.toLowerCase()}
      </Button>
    </div>
  );
}

function StepListFields<T extends DiagramStep & { code?: string | null }>({
  label,
  items,
  disabled,
  max,
  withCode,
  descriptionLabel = "Description",
  onChange,
}: {
  label: string;
  items: T[];
  disabled: boolean;
  max: number;
  withCode?: boolean;
  descriptionLabel?: string;
  onChange: (next: T[]) => void;
}) {
  const update = (i: number, next: T) => onChange(items.map((x, idx) => (idx === i ? next : x)));
  return (
    <div className="space-y-2">
      {items.map((it, i) => (
        <div key={i} className="space-y-2 rounded border border-border bg-background p-3">
          <ItemControls
            label={label}
            index={i}
            total={items.length}
            disabled={disabled}
            onMove={(dir) => onChange(moveItem(items, i, dir))}
            onRemove={() => onChange(items.filter((_, idx) => idx !== i))}
          />
          {withCode ? (
            <FieldRow>
              <FormField label="Number / code">
                <Input value={it.code ?? ""} onChange={(e) => update(i, { ...it, code: e.target.value })} disabled={disabled} />
              </FormField>
              <FormField label="Title">
                <Input value={it.title} onChange={(e) => update(i, { ...it, title: e.target.value })} disabled={disabled} />
              </FormField>
            </FieldRow>
          ) : (
            <FormField label="Title">
              <Input value={it.title} onChange={(e) => update(i, { ...it, title: e.target.value })} disabled={disabled} />
            </FormField>
          )}
          <FormField label={descriptionLabel}>
            <Textarea rows={2} value={it.description ?? ""} onChange={(e) => update(i, { ...it, description: e.target.value })} disabled={disabled} />
          </FormField>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => onChange([...items, { title: "", description: "" } as T])}
        disabled={disabled || items.length >= max}
      >
        <Plus className="mr-1 h-3 w-3" /> Add {label.toLowerCase()}
      </Button>
    </div>
  );
}

function TextInput({ label, value, disabled, onChange, hint }: { label: string; value: string | null | undefined; disabled: boolean; onChange: (v: string) => void; hint?: string }) {
  return (
    <FormField label={label} hint={hint}>
      <Input value={value ?? ""} onChange={(e) => onChange(e.target.value)} disabled={disabled} />
    </FormField>
  );
}

function TextArea({ label, value, disabled, onChange, rows = 3, mono, hint }: { label: string; value: string | null | undefined; disabled: boolean; onChange: (v: string) => void; rows?: number; mono?: boolean; hint?: string }) {
  return (
    <FormField label={label} hint={hint}>
      <Textarea rows={rows} value={value ?? ""} onChange={(e) => onChange(e.target.value)} disabled={disabled} className={mono ? "font-mono text-xs" : undefined} />
    </FormField>
  );
}

// ─── Per-block subforms ─────────────────────────────────────────────────────

export function SplitHeroFields({ block, disabled, onChange }: { block: SplitHeroBlock; disabled: boolean; onChange: OnChange }) {
  return (
    <div className="space-y-3">
      <TextInput label="Eyebrow" value={block.eyebrow} disabled={disabled} onChange={(v) => onChange({ ...block, eyebrow: v })} />
      <TextInput label="Title (page H1)" value={block.title} disabled={disabled} onChange={(v) => onChange({ ...block, title: v })} />
      <TextArea label="Supporting copy" value={block.subtitle} disabled={disabled} onChange={(v) => onChange({ ...block, subtitle: v })} />
      <ImageFields
        label="Photo (right side; below the headline on mobile)"
        image={block.image}
        disabled={disabled}
        altHint="Describe what is visible. Don't infer identity, Nation or client relationships."
        onChange={(image) => onChange({ ...block, image })}
      />
      <FormField label="Buttons (max 3)">
        <ButtonListFields buttons={block.buttons} disabled={disabled} max={3} onChange={(buttons) => onChange({ ...block, buttons })} />
      </FormField>
    </div>
  );
}

export function MediaTextFields({ block, disabled, onChange }: { block: MediaTextBlock; disabled: boolean; onChange: OnChange }) {
  return (
    <div className="space-y-3">
      <FieldRow>
        <TextInput label="Eyebrow" value={block.eyebrow} disabled={disabled} onChange={(v) => onChange({ ...block, eyebrow: v })} />
        <TextInput label="Heading" value={block.heading} disabled={disabled} onChange={(v) => onChange({ ...block, heading: v })} />
      </FieldRow>
      <FieldRow>
        <FormField label="Theme">
          <Select value={block.theme ?? "light"} onValueChange={(v) => onChange({ ...block, theme: v as "dark" | "light" | "tint" })} disabled={disabled}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="light">Light</SelectItem>
              <SelectItem value="tint">Lavender tint</SelectItem>
              <SelectItem value="dark">Dark</SelectItem>
            </SelectContent>
          </Select>
        </FormField>
        <FormField label="Image side (desktop)">
          <Select value={block.imageSide ?? "right"} onValueChange={(v) => onChange({ ...block, imageSide: v as "left" | "right" })} disabled={disabled}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="right">Right</SelectItem>
              <SelectItem value="left">Left</SelectItem>
            </SelectContent>
          </Select>
        </FormField>
      </FieldRow>
      <TextArea label="Body (HTML)" rows={8} mono value={block.bodyHtml} disabled={disabled} onChange={(v) => onChange({ ...block, bodyHtml: v })} hint="Paragraphs and lists. Sanitised on render." />
      <ImageFields label="Photo" image={block.image} disabled={disabled} onChange={(image) => onChange({ ...block, image })} />
      <FormField label="Buttons (optional, max 3)">
        <ButtonListFields buttons={block.buttons ?? []} disabled={disabled} max={3} onChange={(buttons) => onChange({ ...block, buttons })} />
      </FormField>
    </div>
  );
}

export function GovernanceDiagramFields({ block, disabled, onChange }: { block: GovernanceDiagramBlock; disabled: boolean; onChange: OnChange }) {
  return (
    <div className="space-y-3">
      <FieldRow>
        <TextInput label="Eyebrow" value={block.eyebrow} disabled={disabled} onChange={(v) => onChange({ ...block, eyebrow: v })} />
        <TextInput label="Heading" value={block.heading} disabled={disabled} onChange={(v) => onChange({ ...block, heading: v })} />
      </FieldRow>
      <TextArea label="Intro" value={block.intro} disabled={disabled} onChange={(v) => onChange({ ...block, intro: v })} />
      <FormField label="Shared inputs (1–4)" hint="Peer inputs that jointly inform the first step.">
        <StringListFields label="Input" items={block.inputs} max={4} disabled={disabled} onChange={(inputs) => onChange({ ...block, inputs })} />
      </FormField>
      <FormField label="Flow steps (2–6)" hint="The first step is highlighted in brand purple.">
        <StepListFields label="Step" items={block.steps} max={6} disabled={disabled} descriptionLabel="Description (optional)" onChange={(steps) => onChange({ ...block, steps })} />
      </FormField>
      <TextInput label="Feedback loop label" value={block.feedbackLabel} disabled={disabled} onChange={(v) => onChange({ ...block, feedbackLabel: v })} />
      <TextInput label="Guardrails label" value={block.guardrailsLabel} disabled={disabled} onChange={(v) => onChange({ ...block, guardrailsLabel: v })} hint='Defaults to "Applies throughout".' />
      <FormField label="Guardrails (1–6)">
        <StringListFields label="Guardrail" items={block.guardrails} max={6} disabled={disabled} onChange={(guardrails) => onChange({ ...block, guardrails })} />
      </FormField>
      <TextInput label="Caption" value={block.caption} disabled={disabled} onChange={(v) => onChange({ ...block, caption: v })} />
    </div>
  );
}

export function RolesEcosystemFields({ block, disabled, onChange }: { block: RolesEcosystemBlock; disabled: boolean; onChange: OnChange }) {
  return (
    <div className="space-y-3">
      <FieldRow>
        <TextInput label="Eyebrow" value={block.eyebrow} disabled={disabled} onChange={(v) => onChange({ ...block, eyebrow: v })} />
        <TextInput label="Heading" value={block.heading} disabled={disabled} onChange={(v) => onChange({ ...block, heading: v })} />
      </FieldRow>
      <TextArea label="Intro" value={block.intro} disabled={disabled} onChange={(v) => onChange({ ...block, intro: v })} />
      <FieldRow>
        <TextInput label="Centre label" value={block.centerLabel} disabled={disabled} onChange={(v) => onChange({ ...block, centerLabel: v })} />
        <TextInput label="Centre description" value={block.centerDescription} disabled={disabled} onChange={(v) => onChange({ ...block, centerDescription: v })} />
      </FieldRow>
      <FormField label="Roles (3–6)" hint="Arranged as a balanced network on desktop; a list joined to the centre on mobile.">
        <StepListFields label="Role" items={block.roles} max={6} disabled={disabled} onChange={(roles) => onChange({ ...block, roles })} />
      </FormField>
      <TextInput label="Caption" value={block.caption} disabled={disabled} onChange={(v) => onChange({ ...block, caption: v })} />
    </div>
  );
}

export function MethodJourneyFields({ block, disabled, onChange }: { block: MethodJourneyBlock; disabled: boolean; onChange: OnChange }) {
  return (
    <div className="space-y-3">
      <FieldRow>
        <TextInput label="Eyebrow" value={block.eyebrow} disabled={disabled} onChange={(v) => onChange({ ...block, eyebrow: v })} />
        <TextInput label="Heading" value={block.heading} disabled={disabled} onChange={(v) => onChange({ ...block, heading: v })} />
      </FieldRow>
      <FieldRow>
        <TextInput label="Intro" value={block.intro} disabled={disabled} onChange={(v) => onChange({ ...block, intro: v })} />
        <FormField label="Theme">
          <Select value={block.theme ?? "dark"} onValueChange={(v) => onChange({ ...block, theme: v as "dark" | "light" })} disabled={disabled}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="dark">Dark</SelectItem>
              <SelectItem value="light">Light</SelectItem>
            </SelectContent>
          </Select>
        </FormField>
      </FieldRow>
      <FormField label="Stages (2–6)" hint="Keep the approved North Star Method™ stage names.">
        <StepListFields label="Stage" withCode items={block.steps} max={6} disabled={disabled} onChange={(steps) => onChange({ ...block, steps })} />
      </FormField>
      <TextInput label="Throughline (applies to every stage)" value={block.throughline} disabled={disabled} onChange={(v) => onChange({ ...block, throughline: v })} />
    </div>
  );
}

export function ImageDividerFields({ block, disabled, onChange }: { block: ImageDividerBlock; disabled: boolean; onChange: OnChange }) {
  return (
    <div className="space-y-3">
      <ImageFields
        label="Landscape photo"
        image={block.image}
        disabled={disabled}
        altHint="Leave empty for a purely decorative divider."
        onChange={(image) => onChange({ ...block, image })}
      />
      <FieldRow>
        <FormField label="Height">
          <Select value={block.height ?? "md"} onValueChange={(v) => onChange({ ...block, height: v as "sm" | "md" | "lg" })} disabled={disabled}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="sm">Small</SelectItem>
              <SelectItem value="md">Medium</SelectItem>
              <SelectItem value="lg">Large</SelectItem>
            </SelectContent>
          </Select>
        </FormField>
        <TextInput label="Caption (optional)" value={block.caption} disabled={disabled} onChange={(v) => onChange({ ...block, caption: v })} />
      </FieldRow>
    </div>
  );
}
