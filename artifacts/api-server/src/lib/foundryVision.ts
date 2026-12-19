// Microsoft Foundry vision client used to suggest image titles and tags for
// the media library. Provider selection (and the owner-approved interim use
// of Replit Anthropic) lives in imageVision.ts; the Foundry connection and
// deployment names come from the shared layer in lib/ai/foundry.ts.
//
// Configuration (environment):
//   AZURE_FOUNDRY_ENDPOINT          (secret) Foundry resource endpoint
//   AZURE_FOUNDRY_API_KEY           (secret) key for that resource
//   AZURE_FOUNDRY_VISION_DEPLOYMENT optional; vision-capable deployment,
//                                   defaults to gpt-6-luna-1
// Requests go to the OpenAI-style v1 API (<endpoint>/openai/v1) with the
// deployment sent as `model`.
import {
  foundryConnection,
  foundryDeployment,
  type FoundryConnection,
} from "./ai/foundry";

export interface FoundryVisionConfig {
  connection: FoundryConnection;
  deployment: string;
}

const REQUIRED_KEYS = ["AZURE_FOUNDRY_ENDPOINT", "AZURE_FOUNDRY_API_KEY"] as const;

export function missingFoundryVisionKeys(env: NodeJS.ProcessEnv = process.env): string[] {
  return REQUIRED_KEYS.filter((k) => !env[k]?.trim());
}

export function getFoundryVisionConfig(
  env: NodeJS.ProcessEnv = process.env,
): FoundryVisionConfig | null {
  const connection = foundryConnection(env);
  if (!connection) return null;
  return { connection, deployment: foundryDeployment("vision", env) };
}

/** Chat-completions URL on Foundry's v1 API (deployment goes in the body). */
export function chatCompletionsUrl(cfg: FoundryVisionConfig): string {
  return `${cfg.connection.openaiBaseURL}/chat/completions`;
}

export interface ImageSuggestion {
  title: string;
  tags: string[];
}

export const TITLE_MAX = 100;
export const TAGS_MIN = 3;
export const TAGS_MAX = 6;

export const SYSTEM_PROMPT = [
  "You name images for a marketing website's media library.",
  "Look at the image and return JSON: {\"title\": string, \"tags\": string[]}.",
  `title: a specific, descriptive phrase of what the image shows, under ${TITLE_MAX} characters,`,
  "usable as alt text. Sentence case, no trailing period, do not start with",
  "\"Image of\", \"Photo of\" or \"Picture of\". Name recognisable places or landmarks when you are confident.",
  "If the image is mostly text (a slide, chart or diagram), describe its topic.",
  `tags: ${TAGS_MIN} to ${TAGS_MAX} short lowercase search keywords (one or two words each) for what is shown.`,
  "Return only the JSON object.",
].join(" ");

function cleanTitle(raw: unknown): string {
  let t = typeof raw === "string" ? raw : "";
  t = t.replace(/\s+/g, " ").trim();
  t = t.replace(/^["'“”]+|["'“”]+$/g, "").trim();
  t = t.replace(/^(an?\s+)?(image|photo|photograph|picture)\s+(of|showing)\s+/i, "").trim();
  t = t.replace(/[.\s]+$/, "");
  if (t.length > TITLE_MAX) {
    const cut = t.slice(0, TITLE_MAX);
    const lastSpace = cut.lastIndexOf(" ");
    t = (lastSpace > 40 ? cut.slice(0, lastSpace) : cut).replace(/[,;:\-\s]+$/, "");
  }
  if (t) t = t.charAt(0).toUpperCase() + t.slice(1);
  return t;
}

function cleanTags(raw: unknown): string[] {
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
      ? raw.split(",")
      : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    if (typeof item !== "string") continue;
    const tag = item
      .toLowerCase()
      .replace(/^#/, "")
      .replace(/[^\p{L}\p{N}\s&-]/gu, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 40)
      .trim();
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    out.push(tag);
    if (out.length >= TAGS_MAX) break;
  }
  return out;
}

/** Parse and normalise the model's JSON reply. Throws when unusable. */
export function parseSuggestion(content: string): ImageSuggestion {
  const match = content.match(/\{[\s\S]*\}/);
  if (!match) throw new Error("Foundry reply did not contain JSON");
  let data: unknown;
  try {
    data = JSON.parse(match[0]);
  } catch {
    throw new Error("Foundry reply was not valid JSON");
  }
  const obj = (data ?? {}) as Record<string, unknown>;
  const title = cleanTitle(obj.title);
  const tags = cleanTags(obj.tags);
  if (!title) throw new Error("Foundry reply had no title");
  return { title, tags };
}

export class FoundryNotConfiguredError extends Error {
  constructor() {
    super(
      `Microsoft Foundry is not configured (missing ${missingFoundryVisionKeys().join(", ")}).`,
    );
    this.name = "FoundryNotConfiguredError";
  }
}

/**
 * Ask the Foundry vision deployment for a title and tags for one JPEG.
 * `hint` is optional context (e.g. the original file name) the model may use
 * only when it is meaningful.
 */
export async function suggestImageTitleAndTags(
  jpeg: Buffer,
  opts: { hint?: string | null; signal?: AbortSignal } = {},
): Promise<ImageSuggestion> {
  const cfg = getFoundryVisionConfig();
  if (!cfg) throw new FoundryNotConfiguredError();

  const userText = opts.hint?.trim()
    ? `Original file name (may be meaningless, ignore it if so): ${opts.hint.trim().slice(0, 120)}`
    : "Describe this image.";

  // GPT-6 deployments are reasoning models: they take max_completion_tokens
  // (which also covers reasoning tokens) and reject a custom temperature.
  const body: Record<string, unknown> = {
    model: cfg.deployment,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      {
        role: "user",
        content: [
          { type: "text", text: userText },
          {
            type: "image_url",
            image_url: { url: `data:image/jpeg;base64,${jpeg.toString("base64")}`, detail: "low" },
          },
        ],
      },
    ],
    max_completion_tokens: 2000,
    response_format: { type: "json_object" },
  };

  const res = await fetch(chatCompletionsUrl(cfg), {
    method: "POST",
    headers: { "Content-Type": "application/json", "api-key": cfg.connection.apiKey },
    body: JSON.stringify(body),
    signal: opts.signal ?? AbortSignal.timeout(60_000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    const err = new Error(
      `Microsoft Foundry request to deployment ${cfg.deployment} failed (${res.status}): ${text.slice(0, 300)}`,
    ) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string | null } }>;
  };
  const content = json.choices?.[0]?.message?.content ?? "";
  return parseSuggestion(content);
}
