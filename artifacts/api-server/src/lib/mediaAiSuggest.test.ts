import { test, after } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { db, pool, mediaTable } from "@workspace/db";
import {
  chatCompletionsTarget,
  getFoundryVisionConfig,
  missingFoundryVisionKeys,
  parseSuggestion,
} from "./foundryVision";
import {
  backfillOne,
  isPlaceholderTitle,
  loadImageJpeg,
  mapWithConcurrency,
  storageSourceFor,
  suggestOnUpload,
} from "./mediaAiSuggest";
import { activeVisionProvider } from "./imageVision";

test("parseSuggestion normalises title and tags", () => {
  const s = parseSuggestion(
    '```json\n{"title":"Image of minneapolis skyline at dusk over the Mississippi.","tags":["Minneapolis","#Skyline","city","city","River!","dusk","bridge","extra"]}\n```',
  );
  assert.equal(s.title, "Minneapolis skyline at dusk over the Mississippi");
  assert.deepEqual(s.tags, ["minneapolis", "skyline", "city", "river", "dusk", "bridge"]);
});

test("parseSuggestion caps long titles at a word boundary", () => {
  const long = "A ".repeat(10) + "very long description ".repeat(10);
  const s = parseSuggestion(JSON.stringify({ title: long, tags: [] }));
  assert.ok(s.title.length <= 100, `length ${s.title.length}`);
  assert.ok(!s.title.endsWith(" "));
});

test("parseSuggestion rejects replies with no title", () => {
  assert.throws(() => parseSuggestion('{"tags":["a"]}'));
  assert.throws(() => parseSuggestion("I cannot help with that"));
});

test("Foundry config is reported missing without all keys", () => {
  assert.deepEqual(missingFoundryVisionKeys({}), [
    "AZURE_FOUNDRY_ENDPOINT",
    "AZURE_FOUNDRY_API_KEY",
    "AZURE_FOUNDRY_VISION_DEPLOYMENT",
  ]);
  assert.equal(getFoundryVisionConfig({}), null);
});

test("chatCompletionsTarget handles each Foundry endpoint style", () => {
  const base = { apiKey: "k", deployment: "gpt-4o", apiVersion: null };
  const dep = chatCompletionsTarget({ ...base, endpoint: "https://r.openai.azure.com" });
  assert.equal(dep.modelInBody, false);
  assert.match(dep.url, /\/openai\/deployments\/gpt-4o\/chat\/completions\?api-version=/);
  const models = chatCompletionsTarget({ ...base, endpoint: "https://r.services.ai.azure.com/models" });
  assert.equal(models.modelInBody, true);
  assert.match(models.url, /\/models\/chat\/completions\?api-version=/);
  const v1 = chatCompletionsTarget({ ...base, endpoint: "https://r.openai.azure.com/openai/v1" });
  assert.equal(v1.url, "https://r.openai.azure.com/openai/v1/chat/completions");
});

test("isPlaceholderTitle matches the UI's rules", () => {
  assert.equal(isPlaceholderTitle({ altText: "Image: AdobeStock_123" }), true);
  assert.equal(isPlaceholderTitle({ altText: "Slide3" }), true);
  assert.equal(isPlaceholderTitle({ altText: "wix:https://static.wixstatic.com/media/x~mv2.jpg" }), true);
  assert.equal(isPlaceholderTitle({ altText: "Picture2A", originalName: "Picture2A.png" }), true);
  assert.equal(isPlaceholderTitle({ altText: "Team workshop in Seattle" }), false);
});

test("only canonical upload keys are readable (no external or private URLs)", () => {
  assert.equal(
    storageSourceFor({ storageKey: "/objects/uploads/d27c3a0a-466d-4978-bac9-3fbf29a4e7ac" }),
    "/api/storage/objects/uploads/d27c3a0a-466d-4978-bac9-3fbf29a4e7ac",
  );
  for (const storageKey of [
    "http://169.254.169.254/latest/meta-data/",
    "https://127.0.0.1:8080/admin",
    "http://10.0.0.5/image.jpg",
    "//evil.example/x.jpg",
    "/objects/uploads/../../internal",
    "/objects/uploads/a/b",
    "/objects/private/secret",
    "/api/storage/objects/uploads/x?redirect=http://10.0.0.1",
    "",
  ]) {
    assert.equal(storageSourceFor({ storageKey }), null, storageKey);
  }
});

test("loadImageJpeg refuses non-canonical keys without any network request", async () => {
  const realFetch = globalThis.fetch;
  let fetched = false;
  globalThis.fetch = (async () => {
    fetched = true;
    throw new Error("should not fetch");
  }) as typeof fetch;
  try {
    await assert.rejects(loadImageJpeg({ storageKey: "http://169.254.169.254/latest" }));
    assert.equal(fetched, false);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("loadImageJpeg only calls our loopback storage route and refuses redirects", async () => {
  const realFetch = globalThis.fetch;
  const realPort = process.env.PORT;
  const calls: Array<{ url: string; redirect?: RequestInit["redirect"] }> = [];
  process.env.PORT = "8080";
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), redirect: init?.redirect });
    throw new TypeError("redirect mode is set to error");
  }) as typeof fetch;
  try {
    await assert.rejects(loadImageJpeg({ storageKey: "/objects/uploads/abc123" }));
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "http://127.0.0.1:8080/api/storage/objects/uploads/abc123?w=1024&fmt=jpeg");
    assert.equal(calls[0].redirect, "error");
  } finally {
    globalThis.fetch = realFetch;
    if (realPort === undefined) delete process.env.PORT;
    else process.env.PORT = realPort;
  }
});

test("provider: Foundry preferred, Replit Anthropic as approved interim, else none", () => {
  const foundry = {
    AZURE_FOUNDRY_ENDPOINT: "https://r.openai.azure.com",
    AZURE_FOUNDRY_API_KEY: "k",
    AZURE_FOUNDRY_VISION_DEPLOYMENT: "gpt-4o",
  };
  const anthropic = { AI_INTEGRATIONS_ANTHROPIC_BASE_URL: "http://x", AI_INTEGRATIONS_ANTHROPIC_API_KEY: "k" };
  assert.equal(activeVisionProvider({ ...foundry, ...anthropic }), "foundry");
  assert.equal(activeVisionProvider(anthropic), "replit-anthropic");
  assert.equal(activeVisionProvider({}), null);
});

test("mapWithConcurrency limits in-flight work and keeps order", async () => {
  let inFlight = 0;
  let peak = 0;
  const out = await mapWithConcurrency([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
    inFlight++;
    peak = Math.max(peak, inFlight);
    await new Promise((r) => setTimeout(r, 5));
    inFlight--;
    return n * 2;
  });
  assert.deepEqual(out, [2, 4, 6, 8, 10, 12, 14]);
  assert.ok(peak <= 3);
});

// --- DB-backed: the bulk run never overwrites editor-written titles/tags ---
const created: string[] = [];
async function insertRow(altText: string, tags: string[] = []) {
  const [row] = await db
    .insert(mediaTable)
    .values({
      storageKey: `/objects/uploads/ai-suggest-test-${crypto.randomUUID()}`,
      publicUrl: "/api/storage/objects/uploads/ai-suggest-test",
      mime: "image/jpeg",
      altText,
      originalName: "Slide3.png",
      tags,
    })
    .returning();
  created.push(row.id);
  return row;
}
const fake = async () => ({ title: "Minneapolis skyline at dusk", tags: ["minneapolis", "skyline", "city"] });

after(async () => {
  for (const id of created) await db.delete(mediaTable).where(eq(mediaTable.id, id));
  await pool.end();
});

test("backfillOne fills placeholder title and empty tags", async () => {
  const row = await insertRow("Image: Slide3");
  const r = await backfillOne(row.id, fake);
  assert.equal(r.outcome, "updated");
  const saved = await db.query.mediaTable.findFirst({ where: eq(mediaTable.id, row.id) });
  assert.equal(saved?.altText, "Minneapolis skyline at dusk");
  assert.deepEqual(saved?.tags, ["minneapolis", "skyline", "city"]);
});

test("backfillOne keeps editor tags when filling a placeholder title", async () => {
  const row = await insertRow("Slide3", ["Hero"]);
  const r = await backfillOne(row.id, fake);
  assert.equal(r.outcome, "updated");
  const saved = await db.query.mediaTable.findFirst({ where: eq(mediaTable.id, row.id) });
  assert.equal(saved?.altText, "Minneapolis skyline at dusk");
  assert.deepEqual(saved?.tags, ["Hero"]);
});

test("backfillOne skips titles an editor wrote", async () => {
  const row = await insertRow("Our team at the Seattle offsite");
  let called = false;
  const r = await backfillOne(row.id, async () => {
    called = true;
    return fake();
  });
  assert.equal(r.outcome, "skipped");
  assert.equal(called, false);
  const saved = await db.query.mediaTable.findFirst({ where: eq(mediaTable.id, row.id) });
  assert.equal(saved?.altText, "Our team at the Seattle offsite");
});

test("backfillOne does not clobber a title edited while generating", async () => {
  const row = await insertRow("Image: Slide3");
  const r = await backfillOne(row.id, async () => {
    await db.update(mediaTable).set({ altText: "Editor's title" }).where(eq(mediaTable.id, row.id));
    return fake();
  });
  assert.equal(r.outcome, "skipped");
  const saved = await db.query.mediaTable.findFirst({ where: eq(mediaTable.id, row.id) });
  assert.equal(saved?.altText, "Editor's title");
});

test("backfillOne reports model failures without saving", async () => {
  const row = await insertRow("Image: Slide3");
  const r = await backfillOne(row.id, async () => {
    throw new Error("boom");
  });
  assert.equal(r.outcome, "failed");
  assert.equal(r.reason, "boom");
});

test("suggestOnUpload does nothing when no vision provider is configured", async () => {
  const row = await insertRow("Image: Slide3");
  let called = false;
  const p = suggestOnUpload(row, {
    configured: false,
    suggest: async () => {
      called = true;
      return fake();
    },
  });
  assert.equal(p, null);
  assert.equal(called, false);
});

test("suggestOnUpload skips non-images and editor-written titles", async () => {
  const quiet = { info: () => {}, warn: () => {} };
  assert.equal(
    suggestOnUpload({ id: "x", mime: "application/pdf", altText: "Document: a", originalName: "a.pdf" }, { configured: true, log: quiet }),
    null,
  );
  const row = await insertRow("Our team at the Seattle offsite");
  assert.equal(suggestOnUpload(row, { configured: true, suggest: fake, log: quiet }), null);
});

test("suggestOnUpload fills a fresh upload's placeholder title and tags", async () => {
  const quiet = { info: () => {}, warn: () => {} };
  const row = await insertRow("Image: Slide3");
  const r = await suggestOnUpload(row, { configured: true, suggest: fake, log: quiet });
  assert.equal(r?.outcome, "updated");
  const saved = await db.query.mediaTable.findFirst({ where: eq(mediaTable.id, row.id) });
  assert.equal(saved?.altText, "Minneapolis skyline at dusk");
  assert.deepEqual(saved?.tags, ["minneapolis", "skyline", "city"]);
});

test("suggestOnUpload keeps a rename made before the suggestion arrives", async () => {
  const quiet = { info: () => {}, warn: () => {} };
  const row = await insertRow("Image: Slide3");
  const r = await suggestOnUpload(row, {
    configured: true,
    log: quiet,
    suggest: async () => {
      await db.update(mediaTable).set({ altText: "Editor's title" }).where(eq(mediaTable.id, row.id));
      return fake();
    },
  });
  assert.equal(r?.outcome, "skipped");
  const saved = await db.query.mediaTable.findFirst({ where: eq(mediaTable.id, row.id) });
  assert.equal(saved?.altText, "Editor's title");
  assert.deepEqual(saved?.tags, []);
});
