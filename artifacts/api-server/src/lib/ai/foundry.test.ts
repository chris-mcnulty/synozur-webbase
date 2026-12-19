import { test } from "node:test";
import assert from "node:assert/strict";
import {
  activeAiProvider,
  classifyAiError,
  describeChatTarget,
  foundryConnection,
  foundryDeployment,
  resolveChatModel,
} from "./foundry";

const FOUNDRY = { AZURE_FOUNDRY_ENDPOINT: "https://synozur-galaxyai-resource.services.ai.azure.com/api/projects/synozur-galaxyai", AZURE_FOUNDRY_API_KEY: "k" };
const REPLIT = { AI_INTEGRATIONS_ANTHROPIC_BASE_URL: "http://x", AI_INTEGRATIONS_ANTHROPIC_API_KEY: "k" };

test("provider: Foundry wins whenever configured; Replit only as interim", () => {
  assert.equal(activeAiProvider({ ...FOUNDRY, ...REPLIT }), "foundry");
  assert.equal(activeAiProvider(REPLIT), "replit-anthropic");
  assert.equal(activeAiProvider({}), null);
});

test("foundryConnection derives the Anthropic and OpenAI v1 base URLs", () => {
  const c = foundryConnection(FOUNDRY)!;
  assert.equal(c.anthropicBaseURL, "https://synozur-galaxyai-resource.services.ai.azure.com/anthropic");
  assert.equal(c.openaiBaseURL, "https://synozur-galaxyai-resource.services.ai.azure.com/openai/v1");
  const oai = foundryConnection({ ...FOUNDRY, AZURE_FOUNDRY_ENDPOINT: "https://res.openai.azure.com/" })!;
  assert.equal(oai.anthropicBaseURL, "https://res.services.ai.azure.com/anthropic");
  assert.equal(oai.openaiBaseURL, "https://res.openai.azure.com/openai/v1");
  const over = foundryConnection({ ...FOUNDRY, AZURE_FOUNDRY_ANTHROPIC_BASE_URL: "https://x/anthropic/" })!;
  assert.equal(over.anthropicBaseURL, "https://x/anthropic");
  assert.equal(foundryConnection({ AZURE_FOUNDRY_ENDPOINT: "https://x" }), null);
});

test("deployment names default and can be overridden by env", () => {
  assert.equal(foundryDeployment("fast", {}), "claude-haiku-5-5");
  assert.equal(foundryDeployment("standard", {}), "claude-sonnet-5");
  assert.equal(foundryDeployment("premium", {}), "claude-opus-5-5");
  assert.equal(foundryDeployment("vision", {}), "gpt-6-luna-1");
  assert.equal(foundryDeployment("gpt-sol", {}), "gpt-6.2-sol-1");
  assert.equal(foundryDeployment("gpt-astra", {}), "gpt-6.2-astra-1");
  assert.equal(foundryDeployment("standard", { AZURE_FOUNDRY_DEPLOYMENT_STANDARD: "claude-sonnet-5-5" }), "claude-sonnet-5-5");
});

test("resolveChatModel maps option ids, deployments and older names to tiers", () => {
  assert.equal(resolveChatModel("standard", {}), "standard");
  assert.equal(resolveChatModel("claude-haiku-5-5", {}), "fast");
  assert.equal(resolveChatModel("claude-sonnet-5", {}), "standard");
  assert.equal(resolveChatModel("claude-opus-5-5", {}), "premium");
  assert.equal(resolveChatModel("gpt-6.2-sol-1", {}), "gpt-sol");
  assert.equal(resolveChatModel("gpt-6.2-astra", {}), "gpt-astra");
  // Older names map to the matching current tier.
  assert.equal(resolveChatModel("claude-sonnet-4-6", {}), "standard");
  assert.equal(resolveChatModel("claude-haiku-4-5", {}), "fast");
  assert.equal(resolveChatModel("claude-opus-4-7", {}), "premium");
  assert.equal(resolveChatModel("claude-3-5-haiku-latest", {}), "fast");
  // Swapped deployment names are recognised too.
  assert.equal(resolveChatModel("my-sonnet", { AZURE_FOUNDRY_DEPLOYMENT_STANDARD: "my-sonnet" }), "standard");
  assert.equal(resolveChatModel("llama-3", {}), null);
  assert.equal(resolveChatModel(undefined, {}), null);
});

test("GPT options are unavailable without Foundry (no silent substitution)", () => {
  const saved = { ...process.env };
  try {
    delete process.env.AZURE_FOUNDRY_ENDPOINT;
    delete process.env.AZURE_FOUNDRY_API_KEY;
    Object.assign(process.env, REPLIT);
    assert.equal(describeChatTarget("gpt-sol"), null);
    assert.deepEqual(describeChatTarget("standard"), { provider: "replit-anthropic", model: "claude-sonnet-5" });
    Object.assign(process.env, FOUNDRY);
    assert.deepEqual(describeChatTarget("gpt-sol")?.provider, "foundry");
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  }
});

test("classifyAiError separates auth, deployment, quota and timeout failures", () => {
  assert.equal(classifyAiError({ status: 401, message: "Unauthorized" }).kind, "auth");
  assert.equal(classifyAiError({ status: 404, message: "DeploymentNotFound" }).kind, "deployment");
  assert.equal(classifyAiError({ status: 400, message: "model claude-3-5-haiku-latest is deprecated" }).kind, "deployment");
  assert.equal(classifyAiError({ status: 429, message: "Too Many Requests" }).kind, "quota");
  assert.equal(classifyAiError(new Error("Request timed out.")).kind, "timeout");
  assert.equal(classifyAiError({ status: 400, message: "Unsupported parameter: temperature" }).kind, "bad-request");
});
