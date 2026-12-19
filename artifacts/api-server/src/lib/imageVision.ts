// Chooses the vision provider for media title/tag suggestions.
//
// Microsoft Foundry is the preferred provider. Until Foundry credentials are
// added, the site owner explicitly approved (Dec 2026) using the Replit
// Anthropic AI integration instead. The active provider is always reported
// to the UI so the choice is disclosed to editors — never silent.
import {
  AI_PROVIDER_LABELS,
  getClaudeClient,
  logAiFailure,
  REPLIT_INTERIM_MODELS,
  type AiProvider,
} from "./ai/foundry";
import {
  getFoundryVisionConfig,
  parseSuggestion,
  suggestImageTitleAndTags as foundrySuggest,
  SYSTEM_PROMPT,
  type ImageSuggestion,
} from "./foundryVision";
import { logger } from "./logger";

export type VisionProvider = AiProvider;

export const PROVIDER_LABELS: Record<VisionProvider, string> = AI_PROVIDER_LABELS;

function anthropicConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return !!env.AI_INTEGRATIONS_ANTHROPIC_BASE_URL?.trim() && !!env.AI_INTEGRATIONS_ANTHROPIC_API_KEY?.trim();
}

export function activeVisionProvider(env: NodeJS.ProcessEnv = process.env): VisionProvider | null {
  if (getFoundryVisionConfig(env)) return "foundry";
  if (anthropicConfigured(env)) return "replit-anthropic";
  return null;
}

export class VisionNotConfiguredError extends Error {
  constructor() {
    super("No AI vision provider is configured (Microsoft Foundry or Replit Anthropic).");
    this.name = "VisionNotConfiguredError";
  }
}

async function anthropicSuggest(
  jpeg: Buffer,
  opts: { hint?: string | null },
): Promise<ImageSuggestion> {
  // Only reached while Foundry is not configured, so this is the Replit
  // interim fast tier (Claude Haiku 5.5).
  const { client, model } = await getClaudeClient("fast");
  const userText = opts.hint?.trim()
    ? `Original file name (may be meaningless, ignore it if so): ${opts.hint.trim().slice(0, 120)}`
    : "Describe this image.";
  const result = await client.messages.create(
    {
      model,
      max_tokens: 400,
      thinking: { type: "disabled" },
      system: SYSTEM_PROMPT,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "image",
              source: { type: "base64", media_type: "image/jpeg", data: jpeg.toString("base64") },
            },
            { type: "text", text: userText },
          ],
        },
      ],
    },
    { timeout: 45_000 },
  );
  const text = result.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  return parseSuggestion(text);
}

/** Title + tags for one JPEG from the active provider. */
export async function suggestTitleAndTags(
  jpeg: Buffer,
  opts: { hint?: string | null } = {},
): Promise<ImageSuggestion> {
  const provider = activeVisionProvider();
  if (!provider) throw new VisionNotConfiguredError();
  const model =
    provider === "foundry" ? (getFoundryVisionConfig()?.deployment ?? null) : REPLIT_INTERIM_MODELS.fast;
  try {
    const suggestion =
      provider === "foundry" ? await foundrySuggest(jpeg, opts) : await anthropicSuggest(jpeg, opts);
    logger.info(
      { feature: "media-ai-suggest", aiProvider: provider, aiDeployment: model },
      "media-ai-suggest: AI vision suggestion succeeded",
    );
    return suggestion;
  } catch (err) {
    logAiFailure(err, { feature: "media-ai-suggest", provider, model });
    throw err;
  }
}
