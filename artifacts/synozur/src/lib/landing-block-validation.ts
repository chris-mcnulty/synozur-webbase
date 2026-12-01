import type { LandingPageBlock, LandingPageBlockImage, LandingPageCTA } from "@/lib/api-landing-pages";

// Client-side mirror of the server's landing-page block contract (see
// api-server routes/landingPagesSchema.ts). Lets the editor point at the
// exact block/field before a save round-trip; the server stays the source
// of truth and rejects anything this misses.

const blank = (s: string | null | undefined) => !s || !s.trim();

function imageProblems(img: LandingPageBlockImage | null | undefined, needsAlt: boolean): string[] {
  if (!img || blank(img.url)) return ["choose an image"];
  const out: string[] = [];
  if (needsAlt && blank(img.alt)) out.push("add image alt text");
  for (const [k, v] of [["focal X", img.focalX], ["focal Y", img.focalY]] as const) {
    if (v != null && (Number.isNaN(v) || v < 0 || v > 100)) out.push(`${k} must be 0–100`);
  }
  return out;
}

function buttonProblems(buttons: LandingPageCTA[] | null | undefined, max: number): string[] {
  const list = buttons ?? [];
  const out: string[] = [];
  if (list.length > max) out.push(`use at most ${max} buttons`);
  if (list.some((b) => blank(b.label) || blank(b.href))) out.push("every button needs a label and link");
  return out;
}

function countProblem(label: string, n: number, min: number, max: number): string[] {
  return n < min || n > max ? [`${label}: use ${min}–${max} (currently ${n})`] : [];
}

export function blockProblems(block: LandingPageBlock): string[] {
  switch (block.type) {
    case "splitHero":
      return [
        ...(blank(block.title) ? ["add a title"] : []),
        ...imageProblems(block.image, true),
        ...buttonProblems(block.buttons, 3),
      ];
    case "mediaText":
      return [
        ...(blank(block.heading) ? ["add a heading"] : []),
        ...imageProblems(block.image, true),
        ...buttonProblems(block.buttons, 3),
      ];
    case "governanceDiagram":
      return [
        ...(blank(block.heading) ? ["add a heading"] : []),
        ...countProblem("Inputs", block.inputs.length, 1, 4),
        ...(block.inputs.some(blank) ? ["fill in every input label"] : []),
        ...countProblem("Steps", block.steps.length, 2, 6),
        ...(block.steps.some((s) => blank(s.title)) ? ["fill in every step title"] : []),
        ...(blank(block.feedbackLabel) ? ["add the feedback-loop label"] : []),
        ...countProblem("Guardrails", block.guardrails.length, 1, 6),
        ...(block.guardrails.some(blank) ? ["fill in every guardrail"] : []),
        ...(blank(block.caption) ? ["add a caption"] : []),
      ];
    case "rolesEcosystem":
      return [
        ...(blank(block.heading) ? ["add a heading"] : []),
        ...(blank(block.centerLabel) ? ["add the centre label"] : []),
        ...countProblem("Roles", block.roles.length, 3, 6),
        ...(block.roles.some((r) => blank(r.title)) ? ["fill in every role title"] : []),
        ...(blank(block.caption) ? ["add a caption"] : []),
      ];
    case "methodJourney":
      return [
        ...(blank(block.heading) ? ["add a heading"] : []),
        ...countProblem("Stages", block.steps.length, 2, 6),
        ...(block.steps.some((s) => blank(s.title)) ? ["fill in every stage name"] : []),
      ];
    case "imageDivider":
      return imageProblems(block.image, false);
    case "cta":
      return block.backgroundImage ? imageProblems(block.backgroundImage, false) : [];
    default:
      return [];
  }
}

/** One message per invalid block, e.g. "Block 3 (Governance diagram): add a caption". */
export function validateBlocks(
  blocks: LandingPageBlock[],
  labels: Record<LandingPageBlock["type"], string>,
): string[] {
  return blocks.flatMap((b, i) => {
    const problems = blockProblems(b);
    return problems.length ? [`Block ${i + 1} (${labels[b.type]}): ${problems.join("; ")}`] : [];
  });
}
