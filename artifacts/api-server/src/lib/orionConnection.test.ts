import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import { fetchOrionDirect, resolveOrionBaseUrl } from "./orionConnection";

test("migrates the exact retired HTTPS production origin before authentication", () => {
  for (const value of [
    "https://models.synozur.com",
    "https://models.synozur.com/",
    "https://MODELS.SYNOZUR.COM:443",
  ]) {
    assert.equal(resolveOrionBaseUrl(value), "https://orion.synozur.com");
  }
  assert.equal(
    resolveOrionBaseUrl("https://models.synozur.com/prefix"),
    "https://orion.synozur.com/prefix",
  );
});

test("preserves explicit custom/preview bases and missing configuration", () => {
  assert.equal(resolveOrionBaseUrl(undefined), "");
  assert.equal(resolveOrionBaseUrl(""), "");
  for (const base of [
    "https://orion.synozur.com",
    "https://preview.example.test",
    "https://models.synozur.com.evil.invalid",
    "https://models.synozur.com:8443",
    "http://127.0.0.1:5000",
  ]) {
    assert.equal(resolveOrionBaseUrl(`${base}/`), base);
  }
  assert.throws(() => resolveOrionBaseUrl("not a URL"));
});

async function listen(server: Server): Promise<string> {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  return `http://127.0.0.1:${address.port}`;
}

test("pulls directly with ApiKey auth and exact bounds, without a tenant filter", async (t) => {
  const from = "2026-11-01T00:00:00.000Z";
  const to = "2026-11-01T23:59:59.999Z";
  const server = createServer((req, res) => {
    const url = new URL(req.url!, "http://localhost");
    assert.equal(req.headers.authorization, "ApiKey test-only-key");
    assert.equal(url.pathname, "/api/galaxy/v1/portal/traffic");
    assert.equal(url.searchParams.get("from"), from);
    assert.equal(url.searchParams.get("to"), to);
    assert.equal(url.searchParams.has("domain"), false);
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ data: { totalVisits: 17, from, to } }));
  });
  t.after(() => server.close());
  const base = await listen(server);
  const url = new URL(`${base}/api/galaxy/v1/portal/traffic`);
  url.search = new URLSearchParams({ from, to }).toString();
  const response = await fetchOrionDirect(url.toString(), "test-only-key", AbortSignal.timeout(5_000));
  assert.equal(response.status, 200);
  assert.equal(response.redirected, false);
  assert.deepEqual(await response.json(), { data: { totalVisits: 17, from, to } });
});

test("rejects cross-host redirects without sending credentials to the target", async (t) => {
  let targetCalls = 0;
  const target = createServer((_req, res) => {
    targetCalls++;
    res.end("{}");
  });
  const targetBase = await listen(target);
  const source = createServer((_req, res) => {
    res.writeHead(308, { Location: `${targetBase}/api/galaxy/v1/portal/traffic` });
    res.end();
  });
  t.after(() => { source.close(); target.close(); });
  const sourceBase = await listen(source);
  await assert.rejects(fetchOrionDirect(sourceBase, "test-only-key", AbortSignal.timeout(5_000)));
  assert.equal(targetCalls, 0);
});
