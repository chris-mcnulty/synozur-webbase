// Env-free entry point: lets callers build an Anthropic Messages client for
// a different endpoint (e.g. Microsoft Foundry's Anthropic API) without
// importing ./client, which throws at load when the Replit integration env
// vars are missing.
import Anthropic from "@anthropic-ai/sdk";

export { Anthropic };

export function createAnthropicClient(opts: {
  apiKey: string;
  baseURL: string;
  defaultHeaders?: Record<string, string>;
}): Anthropic {
  return new Anthropic({
    apiKey: opts.apiKey,
    baseURL: opts.baseURL,
    defaultHeaders: opts.defaultHeaders,
  });
}
