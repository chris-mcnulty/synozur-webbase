// Shared AI provider layer. Every text and vision AI feature goes through
// here so provider choice, deployment names and failure logging live in one
// place.
//
// Provider rule (owner preference): Microsoft Foundry whenever its endpoint
// and key are set. Until then the owner-approved interim is the Replit
// Anthropic integration, and the provider is always disclosed (logs, usage
// rows, UI labels). Once Foundry is configured nothing goes to Replit.
//
// Configuration (environment):
//   AZURE_FOUNDRY_ENDPOINT   (secret) any endpoint of the Foundry resource,
//                            e.g. https://<resource>.services.ai.azure.com,
//                            https://<resource>.openai.azure.com, or a project
//                            URL (.../api/projects/<project>).
//   AZURE_FOUNDRY_API_KEY    (secret) key for that resource.
//   Deployment names (plain env vars, defaults below; swapping a deployment
//   needs no code change):
//     AZURE_FOUNDRY_DEPLOYMENT_FAST       claude-haiku-5-5
//     AZURE_FOUNDRY_DEPLOYMENT_STANDARD   claude-sonnet-5
//     AZURE_FOUNDRY_DEPLOYMENT_PREMIUM    claude-opus-5-5
//     AZURE_FOUNDRY_VISION_DEPLOYMENT     gpt-6-luna-1
//     AZURE_FOUNDRY_DEPLOYMENT_GPT_SOL    gpt-6.2-sol-1
//     AZURE_FOUNDRY_DEPLOYMENT_GPT_ASTRA  gpt-6.2-astra-1
//   Optional overrides when the derived URLs don't fit:
//     AZURE_FOUNDRY_ANTHROPIC_BASE_URL  (default https://<resource>.services.ai.azure.com/anthropic)
//     AZURE_FOUNDRY_OPENAI_BASE_URL     (default <endpoint origin>/openai/v1)
import type { Anthropic } from "@workspace/integrations-anthropic-ai/factory";
import OpenAI from "openai";
import { logger } from "../logger";

// ---------------------------------------------------------------------------
// Deployments
// ---------------------------------------------------------------------------

export type ClaudeTier = "fast" | "standard" | "premium";
export type GptOption = "gpt-sol" | "gpt-astra";
export type DeploymentSlot = ClaudeTier | GptOption | "vision";

export const FOUNDRY_DEPLOYMENT_DEFAULTS: Record<DeploymentSlot, string> = {
  fast: "claude-haiku-5-5",
  standard: "claude-sonnet-5",
  premium: "claude-opus-5-5",
  vision: "gpt-6-luna-1",
  "gpt-sol": "gpt-6.2-sol-1",
  "gpt-astra": "gpt-6.2-astra-1",
};

export const FOUNDRY_DEPLOYMENT_ENV: Record<DeploymentSlot, string> = {
  fast: "AZURE_FOUNDRY_DEPLOYMENT_FAST",
  standard: "AZURE_FOUNDRY_DEPLOYMENT_STANDARD",
  premium: "AZURE_FOUNDRY_DEPLOYMENT_PREMIUM",
  vision: "AZURE_FOUNDRY_VISION_DEPLOYMENT",
  "gpt-sol": "AZURE_FOUNDRY_DEPLOYMENT_GPT_SOL",
  "gpt-astra": "AZURE_FOUNDRY_DEPLOYMENT_GPT_ASTRA",
};

/** Foundry deployment name for a slot (env override, else default). */
export function foundryDeployment(
  slot: DeploymentSlot,
  env: NodeJS.ProcessEnv = process.env,
): string {
  return env[FOUNDRY_DEPLOYMENT_ENV[slot]]?.trim() || FOUNDRY_DEPLOYMENT_DEFAULTS[slot];
}

/** Model ids used on the Replit Anthropic interim (Claude tiers only). */
export const REPLIT_INTERIM_MODELS: Record<ClaudeTier, string> = {
  fast: "claude-haiku-5-5",
  standard: "claude-sonnet-5",
  premium: "claude-opus-5-5",
};

// ---------------------------------------------------------------------------
// Provider selection
// ---------------------------------------------------------------------------

export type AiProvider = "foundry" | "replit-anthropic";

export const AI_PROVIDER_LABELS: Record<AiProvider, string> = {
  foundry: "Microsoft Foundry",
  "replit-anthropic": "Anthropic Claude (Replit AI Integrations)",
};

export interface FoundryConnection {
  endpoint: string;
  apiKey: string;
  /** Base URL for the Anthropic SDK (it appends /v1/messages). */
  anthropicBaseURL: string;
  /** Base URL of the OpenAI-style v1 API (…/openai/v1). */
  openaiBaseURL: string;
}

const AZURE_HOST_RE =
  /^([a-z0-9-]+)\.(services\.ai\.azure\.com|openai\.azure\.com|cognitiveservices\.azure\.com)$/i;

export function foundryConnection(
  env: NodeJS.ProcessEnv = process.env,
): FoundryConnection | null {
  const endpoint = env.AZURE_FOUNDRY_ENDPOINT?.trim().replace(/\/+$/, "");
  const apiKey = env.AZURE_FOUNDRY_API_KEY?.trim();
  if (!endpoint || !apiKey) return null;
  let origin = endpoint;
  let resource: string | null = null;
  try {
    const u = new URL(endpoint);
    origin = u.origin;
    resource = AZURE_HOST_RE.exec(u.hostname)?.[1] ?? null;
  } catch {
    // Leave as-is; requests will fail loudly with the bad URL.
  }
  const anthropicBaseURL =
    env.AZURE_FOUNDRY_ANTHROPIC_BASE_URL?.trim().replace(/\/+$/, "") ||
    (resource ? `https://${resource}.services.ai.azure.com/anthropic` : `${origin}/anthropic`);
  const openaiBaseURL =
    env.AZURE_FOUNDRY_OPENAI_BASE_URL?.trim().replace(/\/+$/, "") ||
    (/\/openai\/v1$/i.test(endpoint) ? endpoint : `${origin}/openai/v1`);
  return { endpoint, apiKey, anthropicBaseURL, openaiBaseURL };
}

function replitAnthropicConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return (
    !!env.AI_INTEGRATIONS_ANTHROPIC_BASE_URL?.trim() &&
    !!env.AI_INTEGRATIONS_ANTHROPIC_API_KEY?.trim()
  );
}

/** Foundry when configured, else the owner-approved Replit interim, else null. */
export function activeAiProvider(env: NodeJS.ProcessEnv = process.env): AiProvider | null {
  if (foundryConnection(env)) return "foundry";
  if (replitAnthropicConfigured(env)) return "replit-anthropic";
  return null;
}

export class AiNotConfiguredError extends Error {
  constructor(detail = "No AI provider is configured (Microsoft Foundry or the Replit Anthropic interim).") {
    super(detail);
    this.name = "AiNotConfiguredError";
  }
}

// ---------------------------------------------------------------------------
// Clients (lazy singletons)
// ---------------------------------------------------------------------------

let foundryClaude: { key: string; client: Anthropic } | null = null;
let foundryOpenAI: { key: string; client: OpenAI } | null = null;

async function foundryClaudeClient(conn: FoundryConnection): Promise<Anthropic> {
  const key = `${conn.anthropicBaseURL}|${conn.apiKey}`;
  if (foundryClaude?.key === key) return foundryClaude.client;
  const { createAnthropicClient } = await import("@workspace/integrations-anthropic-ai/factory");
  // Foundry accepts the key as `api-key`; the SDK also sends `x-api-key`.
  const client = createAnthropicClient({
    apiKey: conn.apiKey,
    baseURL: conn.anthropicBaseURL,
    defaultHeaders: { "api-key": conn.apiKey },
  });
  foundryClaude = { key, client };
  return client;
}

export function foundryOpenAIClient(conn: FoundryConnection): OpenAI {
  const key = `${conn.openaiBaseURL}|${conn.apiKey}`;
  if (foundryOpenAI?.key === key) return foundryOpenAI.client;
  const client = new OpenAI({
    apiKey: conn.apiKey,
    baseURL: conn.openaiBaseURL,
    defaultHeaders: { "api-key": conn.apiKey },
  });
  foundryOpenAI = { key, client };
  return client;
}

export interface ClaudeTarget {
  client: Anthropic;
  provider: AiProvider;
  /** Deployment (Foundry) or model id (Replit) to send as `model`. */
  model: string;
}

/** Anthropic Messages client + model for a Claude tier on the active provider. */
export async function getClaudeClient(tier: ClaudeTier): Promise<ClaudeTarget> {
  const conn = foundryConnection();
  if (conn) {
    return { client: await foundryClaudeClient(conn), provider: "foundry", model: foundryDeployment(tier) };
  }
  if (replitAnthropicConfigured()) {
    // Lazy: the integration module throws at load when its env is missing.
    const { anthropic } = await import("@workspace/integrations-anthropic-ai");
    return { client: anthropic as unknown as Anthropic, provider: "replit-anthropic", model: REPLIT_INTERIM_MODELS[tier] };
  }
  throw new AiNotConfiguredError();
}

// ---------------------------------------------------------------------------
// Chat / Ask model options
// ---------------------------------------------------------------------------

export type ChatModelOption = ClaudeTier | GptOption;

export const CHAT_MODEL_OPTIONS: ReadonlyArray<{ id: ChatModelOption; label: string }> = [
  { id: "fast", label: "Claude Haiku 5.5" },
  { id: "standard", label: "Claude Sonnet 5" },
  { id: "premium", label: "Claude Opus 5.5" },
  { id: "gpt-sol", label: "GPT-6.2 Sol" },
  { id: "gpt-astra", label: "GPT-6.2 Astra" },
];

const OPTION_IDS = new Set<string>(CHAT_MODEL_OPTIONS.map((o) => o.id));

/**
 * Map a requested model name to a chat option. Accepts option ids, current
 * deployment names, and older model names (claude-sonnet-4-6 → standard,
 * claude-haiku-* → fast, claude-opus-* → premium). Returns null when the
 * name matches nothing.
 */
export function resolveChatModel(
  name: string | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
): ChatModelOption | null {
  const n = (name ?? "").trim().toLowerCase();
  if (!n) return null;
  if (OPTION_IDS.has(n)) return n as ChatModelOption;
  for (const slot of ["fast", "standard", "premium", "gpt-sol", "gpt-astra"] as const) {
    if (n === foundryDeployment(slot, env).toLowerCase()) return slot;
    if (n === FOUNDRY_DEPLOYMENT_DEFAULTS[slot]) return slot;
  }
  if (n === "haiku" || n.startsWith("claude-haiku") || /^claude-3(-5)?-haiku/.test(n)) return "fast";
  if (n === "sonnet" || n.startsWith("claude-sonnet") || /^claude-3(-5|-7)?-sonnet/.test(n)) return "standard";
  if (n === "opus" || n.startsWith("claude-opus") || /^claude-3-opus/.test(n)) return "premium";
  if (/^gpt-[\d.]+-sol/.test(n)) return "gpt-sol";
  if (/^gpt-[\d.]+-astra/.test(n)) return "gpt-astra";
  return null;
}

function isGptOption(o: ChatModelOption): o is GptOption {
  return o === "gpt-sol" || o === "gpt-astra";
}

// ---------------------------------------------------------------------------
// Failure visibility
// ---------------------------------------------------------------------------

export type AiFailureKind =
  | "not-configured"
  | "auth"
  | "deployment"
  | "quota"
  | "timeout"
  | "bad-request"
  | "other";

export function classifyAiError(err: unknown): { kind: AiFailureKind; status: number | null } {
  if (err instanceof AiNotConfiguredError) return { kind: "not-configured", status: null };
  const e = err as { status?: unknown; message?: unknown; name?: unknown; code?: unknown };
  const status = typeof e?.status === "number" ? e.status : null;
  const msg = `${typeof e?.message === "string" ? e.message : String(err)} ${typeof e?.code === "string" ? e.code : ""}`;
  if (status === 401 || status === 403) return { kind: "auth", status };
  if (status === 429 || /quota|rate.?limit|too many requests/i.test(msg)) return { kind: "quota", status };
  if (
    status === 404 ||
    /deployment.*(not.?found|does not exist)|DeploymentNotFound|model.*(not.?found|does not exist|retired|deprecated)|not_found_error/i.test(msg)
  ) {
    return { kind: "deployment", status };
  }
  if (/timeout|timed out|aborted/i.test(msg) || e?.name === "APIConnectionTimeoutError") {
    return { kind: "timeout", status };
  }
  if (status === 400 || status === 422) return { kind: "bad-request", status };
  return { kind: "other", status };
}

const FAILURE_HINT: Record<AiFailureKind, string> = {
  "not-configured": "no AI provider is configured",
  auth: "authentication failed — check the API key",
  deployment: "deployment or model not found / retired — check the deployment name",
  quota: "quota or rate limit exceeded",
  timeout: "request timed out",
  "bad-request": "request rejected by the model (unsupported parameter?)",
  other: "request failed",
};

/** Log a clear, provider- and deployment-named warning for a failed AI call. */
export function logAiFailure(
  err: unknown,
  ctx: { feature: string; provider: AiProvider | null; model: string | null; fallback?: string },
  log: { warn: (obj: object, msg: string) => void } = logger,
): void {
  const { kind, status } = classifyAiError(err);
  const providerLabel = ctx.provider ? AI_PROVIDER_LABELS[ctx.provider] : "no provider";
  log.warn(
    {
      err,
      feature: ctx.feature,
      aiProvider: ctx.provider,
      aiDeployment: ctx.model,
      aiFailure: kind,
      status,
    },
    `${ctx.feature}: AI call failed on ${providerLabel}` +
      (ctx.model ? ` (deployment ${ctx.model})` : "") +
      ` — ${FAILURE_HINT[kind]}` +
      (ctx.fallback ? `; ${ctx.fallback}` : ""),
  );
}

// ---------------------------------------------------------------------------
// One-shot text completion (Claude tiers)
// ---------------------------------------------------------------------------

export interface CompletionResult {
  text: string;
  provider: AiProvider;
  model: string;
}

/**
 * Single non-streaming Claude message. Throws on failure (callers decide
 * the fallback; use logAiFailure with the error's attached context).
 */
export async function completeText(opts: {
  tier: ClaudeTier;
  feature: string;
  prompt: string;
  system?: string;
  maxTokens: number;
  timeoutMs?: number;
  /** Turn off adaptive thinking — only for the fast tier (Haiku accepts it). */
  noThinking?: boolean;
}): Promise<CompletionResult> {
  const target = await getClaudeClient(opts.tier);
  try {
    const resp = await target.client.messages.create(
      {
        model: target.model,
        max_tokens: opts.maxTokens,
        ...(opts.system ? { system: opts.system } : {}),
        ...(opts.noThinking ? { thinking: { type: "disabled" as const } } : {}),
        messages: [{ role: "user", content: opts.prompt }],
      },
      { timeout: opts.timeoutMs ?? 60_000 },
    );
    const text = resp.content
      .map((b) => (b.type === "text" ? b.text : ""))
      .join("")
      .trim();
    logger.info(
      { feature: opts.feature, aiProvider: target.provider, aiDeployment: target.model },
      `${opts.feature}: AI completion succeeded`,
    );
    return { text, provider: target.provider, model: target.model };
  } catch (err) {
    throw new AiCallError(err, target.provider, target.model);
  }
}

/** Wraps an upstream failure with the provider and deployment that failed. */
export class AiCallError extends Error {
  constructor(
    readonly original: unknown,
    readonly provider: AiProvider,
    readonly model: string,
  ) {
    super(original instanceof Error ? original.message : String(original));
    this.name = "AiCallError";
    const o = original as { status?: unknown };
    if (typeof o?.status === "number") (this as { status?: number }).status = o.status;
  }
}

/** logAiFailure that reads provider/deployment off an AiCallError. */
export function logAiCallFailure(
  err: unknown,
  feature: string,
  fallback?: string,
  log?: { warn: (obj: object, msg: string) => void },
): void {
  if (err instanceof AiCallError) {
    logAiFailure(err.original, { feature, provider: err.provider, model: err.model, fallback }, log);
  } else {
    logAiFailure(err, { feature, provider: activeAiProvider(), model: null, fallback }, log);
  }
}

// ---------------------------------------------------------------------------
// Streaming chat (Chat and Ask)
// ---------------------------------------------------------------------------

type TextBlock = { type: "text"; text: string; cache_control?: { type: "ephemeral" } };
export type StreamMessage = { role: "user" | "assistant"; content: string | TextBlock[] };

export interface StreamUsage {
  inputTokens: number;
  outputTokens: number;
  cacheCreationInputTokens: number;
  cacheReadInputTokens: number;
}

export interface StreamResult {
  provider: AiProvider;
  /** Deployment (Foundry) or model id (Replit) that answered. */
  model: string;
  usage: StreamUsage;
}

export class ModelUnavailableError extends Error {
  constructor(readonly option: ChatModelOption) {
    super(`${CHAT_MODEL_OPTIONS.find((o) => o.id === option)?.label ?? option} needs Microsoft Foundry, which is not configured.`);
    this.name = "ModelUnavailableError";
  }
}

function blocksToText(content: string | TextBlock[]): string {
  return typeof content === "string" ? content : content.map((b) => b.text).join("");
}

/** Provider + deployment a chat option will use right now (no network). */
export function describeChatTarget(option: ChatModelOption): { provider: AiProvider; model: string } | null {
  if (foundryConnection()) return { provider: "foundry", model: foundryDeployment(option) };
  if (isGptOption(option)) return null;
  if (replitAnthropicConfigured()) return { provider: "replit-anthropic", model: REPLIT_INTERIM_MODELS[option] };
  return null;
}

/**
 * Stream a chat reply. Claude options use the Anthropic Messages streaming
 * API (prompt-cache markers on `system` / `messages` are passed through);
 * GPT options use Foundry's OpenAI-style chat completions. `onText` gets
 * each text delta. Usage is normalised to the Anthropic cache-usage shape.
 */
export async function streamChat(opts: {
  option: ChatModelOption;
  system?: string | TextBlock[];
  messages: StreamMessage[];
  maxTokens: number;
  onText: (text: string) => void;
}): Promise<StreamResult> {
  const usage: StreamUsage = {
    inputTokens: 0,
    outputTokens: 0,
    cacheCreationInputTokens: 0,
    cacheReadInputTokens: 0,
  };

  if (isGptOption(opts.option)) {
    const conn = foundryConnection();
    if (!conn) throw new ModelUnavailableError(opts.option);
    const model = foundryDeployment(opts.option);
    const client = foundryOpenAIClient(conn);
    const msgs: OpenAI.Chat.ChatCompletionMessageParam[] = [];
    const sys = opts.system ? blocksToText(opts.system) : "";
    if (sys) msgs.push({ role: "system", content: sys });
    for (const m of opts.messages) msgs.push({ role: m.role, content: blocksToText(m.content) });
    try {
      const stream = await client.chat.completions.create({
        model,
        messages: msgs,
        max_completion_tokens: opts.maxTokens,
        stream: true,
        stream_options: { include_usage: true },
      });
      for await (const chunk of stream) {
        const delta = chunk.choices?.[0]?.delta?.content;
        if (delta) opts.onText(delta);
        if (chunk.usage) {
          const cached = chunk.usage.prompt_tokens_details?.cached_tokens ?? 0;
          usage.inputTokens = Math.max(0, (chunk.usage.prompt_tokens ?? 0) - cached);
          usage.cacheReadInputTokens = cached;
          usage.outputTokens = chunk.usage.completion_tokens ?? 0;
        }
      }
    } catch (err) {
      throw new AiCallError(err, "foundry", model);
    }
    return { provider: "foundry", model, usage };
  }

  const target = await getClaudeClient(opts.option);
  try {
    const stream = target.client.messages.stream({
      model: target.model,
      max_tokens: opts.maxTokens,
      messages: opts.messages,
      ...(opts.system ? { system: opts.system } : {}),
    });
    for await (const event of stream) {
      if (event.type === "message_start") {
        const u = event.message.usage;
        usage.inputTokens = u.input_tokens ?? usage.inputTokens;
        usage.outputTokens = u.output_tokens ?? usage.outputTokens;
        usage.cacheCreationInputTokens = u.cache_creation_input_tokens ?? usage.cacheCreationInputTokens;
        usage.cacheReadInputTokens = u.cache_read_input_tokens ?? usage.cacheReadInputTokens;
      } else if (event.type === "message_delta") {
        usage.outputTokens = event.usage.output_tokens ?? usage.outputTokens;
      } else if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
        opts.onText(event.delta.text);
      }
    }
  } catch (err) {
    throw new AiCallError(err, target.provider, target.model);
  }
  return { provider: target.provider, model: target.model, usage };
}
