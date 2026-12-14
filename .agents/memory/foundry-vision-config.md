---
name: AI provider (Foundry) rule
description: Which provider every AI text/vision feature uses, the disclosure rule, and Foundry quirks.
---

Foundry is the target provider for all AI text + vision. On 2026-12-02 the owner said "use Replit Anthropic for now" because Foundry credentials weren't available, so Replit Anthropic is the approved interim provider; Foundry wins automatically once its endpoint + key secrets exist, and then nothing may go to Replit.

**Why:** the owner prefers Microsoft Foundry; any other provider must be explicitly approved and disclosed, never a silent fallback.
**How to apply:** route new AI calls through the shared Foundry layer, never import the Replit Anthropic client directly. GPT chat options have no Replit equivalent — return a clear "needs Foundry" error, don't substitute Claude. Don't add other fallbacks (e.g. Replit OpenAI) without asking. Keep the provider name visible to editors. Server and client placeholder-title rules are duplicated — change both together. On Foundry, `standard`/`premium` Claude tiers run adaptive thinking by default (only `fast` accepts `noThinking: true`), so never give `standard`/`premium` `completeText` calls a small `maxTokens` budget (like 700) or thinking blocks can exhaust it and return empty text.
