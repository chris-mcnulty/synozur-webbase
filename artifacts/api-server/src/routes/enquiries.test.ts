import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express from "express";
import type { AddressInfo } from "node:net";

// Require a disposable, schema-pushed fixture. Never use the workspace DB,
// contact integrations, Cloudflare or production configuration in this suite.
test("draft lifecycle, anti-spam, concurrency and private handoff", async (t) => {
  if (
    process.env.DATABASE_URL !== "postgresql://fixture@127.0.0.1:55324/postgres"
  ) {
    t.skip("Requires isolated fixture (see handback)");
    return;
  }
  process.env.SESSION_SECRET = randomUUID();
  process.env.NODE_ENV = "test";
  delete process.env.REPLIT_DEV_DOMAIN;
  process.env.SITE_URL = "https://example.test";
  process.env.VITE_TURNSTILE_SITE_KEY = "fixture";
  const { pool } = await import("@workspace/db");
  const { enquiryRouter } = await import("./enquiries");
  const { purgeDrafts } = await import("../lib/enquiryStore");
  const app = express();
  let active = true,
    fail = false;
  const deliveries: unknown[] = [];
  app.use(
    "/api/enquiries",
    enquiryRouter({
      active: () => active,
      verify: async (token, _, review) =>
        token === "fixture-ok" &&
        review?.hostname === "example.test" &&
        !!review.challenge,
      deliver: async (_, data) => {
        deliveries.push(data);
        if (fail) throw Error("synthetic failure");
        return 42;
      },
    }),
  );
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/enquiries/`;
  t.after(async () => {
    server.close();
    await pool.end();
  });
  const clear = () => pool.query("delete from enquiry_drafts");
  await clear();
  const data = {
    name: "Sample Person",
    email: "test@example.test",
    company: "Example",
    message: "Please discuss governance.",
    inquiryType: "consulting",
  };
  const headers = {
    "Idempotency-Key": randomUUID(),
    "User-Permission": "granted",
    "Content-Type": "application/json",
    Origin: "https://example.test",
  };
  const post = async (path: string, body: unknown, h = {}) => {
    const r = await fetch(base + path, {
      method: "POST",
      headers: { ...headers, ...h },
      body: JSON.stringify(body),
    });
    assert.match(r.headers.get("cache-control")!, /no-store/);
    assert.equal(r.headers.get("referrer-policy"), "no-referrer");
    assert.equal(r.headers.get("access-control-allow-origin"), null);
    return {
      code: r.status,
      json: (await r.json()) as {
        status: string;
        expiresAt: string;
        reviewUrl: string;
        data: typeof data;
      },
    };
  };
  const spec = (await (await fetch(base + "openapi.json")).json()) as {
    paths: Record<string, unknown[]>;
  };
  assert.deepEqual(Object.keys(spec.paths), ["/enquiries/drafts"]);
  assert.deepEqual(Object.keys(spec.paths["/enquiries/drafts"]), ["post"]);
  const review = await fetch(base + "review");
  assert.match(review.headers.get("x-robots-tag")!, /noindex/);
  const html = await review.text();
  assert.doesNotMatch(html, /analytics|hubspot|checked|test@example/);
  assert.match(html, /history.replaceState/);
  assert.match(html, /<legend>Enquiry type<\/legend>/);
  const choices = [...html.matchAll(/<input\s+type="radio"[^>]+>/g)].map(
    ([tag]) => {
      assert.match(tag, /name="inquiryType"/);
      assert.doesNotMatch(tag, /disabled|tabindex/);
      return tag.match(/value="([^"]+)"/)?.[1];
    },
  );
  assert.deepEqual(choices, [
    "general",
    "consulting",
    "partnership",
    "software-support",
  ]);
  assert.equal(
    (await post("drafts", data, { "User-Permission": "" })).code,
    403,
  );
  assert.equal(
    (await post("drafts", data, { "Idempotency-Key": "" })).code,
    400,
  );
  for (const bad of [
    { name: " " },
    { company: " " },
    { email: "wrong" },
    { message: "short" },
    { inquiryType: "other" },
    { marketingOptIn: true },
    { message: "x".repeat(4971) },
  ])
    assert.equal((await post("drafts", { ...data, ...bad })).code, 400);
  assert.equal(
    (await post("drafts", { ...data, message: "x".repeat(33000) })).code,
    413,
  );
  const [a, b] = await Promise.all([
    post("drafts", data),
    post("drafts", data),
  ]);
  assert.equal(a.code, 201);
  assert.deepEqual(a, b);
  assert.deepEqual(Object.keys(a.json).sort(), [
    "expiresAt",
    "reviewUrl",
    "status",
  ]);
  assert.equal(a.json.status, "draft");
  assert.ok(
    Math.abs(Date.parse(a.json.expiresAt) - Date.now() - 1800000) < 3000,
  );
  const token = new URL(a.json.reviewUrl).hash.slice(1);
  assert.equal(token.length, 43);
  assert.equal((await post("drafts", { ...data, name: "Changed" })).code, 409);
  const stored = JSON.stringify(
    (await pool.query("select * from enquiry_drafts")).rows,
  );
  assert.ok(!stored.includes(token) && !stored.includes(data.email));
  assert.equal(
    (await post("open", { token }, { Origin: "https://unrelated.test" })).code,
    403,
  );
  for (let i = 0; i < 2; i++)
    assert.deepEqual((await post("open", { token })).json.data, data);
  assert.equal((await post("open", { token: "wrong" })).code, 410);
  const send = {
    token,
    data: {
      ...data,
      inquiryType: "partnership",
      message: "Edited by reviewer.",
    },
    confirm: true,
    website: "",
    turnstileToken: "fixture-ok",
  };
  assert.equal((await post("send", { ...send, website: "spam" })).code, 400);
  assert.equal((await post("send", { ...send, confirm: false })).code, 400);
  assert.equal(
    (await post("send", { ...send, turnstileToken: "bad" })).code,
    403,
  );
  assert.equal(deliveries.length, 0);
  const result = await Promise.all([post("send", send), post("send", send)]);
  assert.deepEqual(result.map((r) => r.code).sort(), [200, 410]);
  assert.equal(deliveries.length, 1);
  assert.deepEqual(deliveries[0], {
    name: data.name,
    company: data.company,
    email: data.email,
    message: "[Partnership]\n\nEdited by reviewer.",
    website: "",
    turnstileToken: "fixture-ok",
    marketingOptIn: false,
  });
  assert.equal((await post("send", send)).code, 429);
  assert.equal((await post("open", { token })).code, 410);
  assert.equal((await post("drafts", data)).code, 409);
  assert.equal(
    (
      await pool.query(
        "select count(*) from enquiry_drafts where payload is not null",
      )
    ).rows[0].count,
    "0",
  );
  await clear();
  const next = async () =>
    new URL(
      (await post("drafts", data, { "Idempotency-Key": randomUUID() })).json
        .reviewUrl,
    ).hash.slice(1);
  const expired = await next();
  await pool.query(
    "update enquiry_drafts set expires_at=now()-interval '1 second'",
  );
  await purgeDrafts();
  assert.equal((await pool.query("select * from enquiry_drafts")).rowCount, 0);
  assert.equal((await post("open", { token: expired })).code, 410);
  assert.equal((await post("send", { ...send, token: expired })).code, 410);
  const retry = { ...send, token: await next() };
  active = false;
  assert.equal((await post("send", retry)).code, 503);
  active = true;
  fail = true;
  assert.equal((await post("send", retry)).code, 502);
  assert.equal((await post("send", retry)).code, 410);
  assert.equal(deliveries.length, 2);
  await clear();
});
