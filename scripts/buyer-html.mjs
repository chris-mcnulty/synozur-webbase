/** Run against the disposable production-mode pair (see docs/agent-findability.md).
 * Use http.request: fetch adds Sec-Fetch-Mode, even when changing User-Agent. */
import http from "node:http";
import test from "node:test";
import assert from "node:assert/strict";
import { answers, sprintSchema } from "../lib/public-pages/index.mjs";

const routes = {
  "/": 21231,
  "/contact": 21231,
  "/book": 8181,
  "/sprint": 8181,
  "/proof": 8181,
  "/fit": 8181,
};
const get = (path, agent, port) =>
  new Promise((resolve, reject) => {
    const headers = { "User-Agent": agent };
    if (agent.startsWith("Mozilla")) headers["Sec-Fetch-Mode"] = "navigate";
    http
      .get({ hostname: "127.0.0.1", port, path, headers }, (r) => {
        let text = "";
        r.setEncoding("utf8");
        r.on("data", (s) => (text += s));
        r.on("end", () =>
          resolve({ text, status: r.statusCode, headers: r.headers }),
        );
      })
      .on("error", reject);
  });
for (const [path, port] of Object.entries(routes))
  test("public HTML " + path, async () => {
    let first;
    for (const agent of [
      "Mozilla/5.0 Chrome/130",
      "curl/8",
      "python-requests/2",
      "NovelReader",
      "HubSpot/1",
      "GPTBot",
      "Googlebot",
      "Bingbot",
      "ClaudeBot",
      "Mozilla/5.0 Chrome/130",
    ]) {
      const { text, status, headers } = await get(
        path + "?ref=fixture",
        agent,
        port,
      );
      assert.equal(status, 200);
      assert.match(headers["content-type"], /^text\/html/);
      assert.match(headers.vary, /User-Agent/i);
      assert.match(headers["cache-control"], /no-store/);
      assert.ok(
        text.includes(`rel="canonical" href="https://www.synozur.com${path}"`),
      );
      for (const marker of [
        "<h1>",
        "<title>",
        '<meta name="description"',
        'rel="canonical"',
        'property="og:title"',
        'property="og:image"',
      ])
        assert.equal(text.split(marker).length, 2, marker);
      assert.match(text, /<script type="module"[^>]*src="\/assets\//);
      assert.doesNotMatch(text, /noindex|enquiries\/review/);
      const body = text.split("<body>")[1];
      for (const link of [
        "/contact",
        "/book",
        "/sprint",
        "/fit",
        "/api/enquiries/openapi.json",
      ])
        assert.ok(body.includes(`href="${link}"`));
      first ??= text;
      assert.equal(text, first);
      if (path === "/sprint") {
        const ld = JSON.parse(
          body.match(/<script type="application\/ld\+json">(.*?)<\/script>/)[1],
        );
        assert.deepEqual(ld, sprintSchema);
        assert.equal(ld["@graph"][1].mainEntity.length, 6);
        const visible = body
          .split("<main>")[1]
          .replace(/<[^>]+>/g, "")
          .replaceAll("&amp;", "&");
        for (const { question, text } of answers)
          assert.ok(visible.includes(question + text));
      }
    }
    const social = await get(path, "LinkedInBot/1.0", port);
    assert.match(social.text, /og:title/);
    assert.doesNotMatch(social.text, /id="root"/);
    assert.match(social.headers.vary, /User-Agent/i);
  });
test("discovery, Resources and private landing", async () => {
  const guide = await get("/llms.txt", "curl", 21231);
  for (const p of [
    "/sprint",
    "/fit",
    "/book",
    "/contact",
    "/api/enquiries/openapi.json",
  ])
    assert.ok(guide.text.includes(p));
  assert.doesNotMatch(guide.text, /enquiries\/review/);
  assert.equal((await get("/resources", "Mozilla", 21231)).status, 200);
  const r = await get("/api/enquiries/review", "Mozilla", 8181);
  assert.equal(r.headers["referrer-policy"], "no-referrer");
  assert.match(r.headers["cache-control"], /no-store/);
  assert.match(r.headers["x-robots-tag"], /noindex/);
});
