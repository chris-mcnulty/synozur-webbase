/**
 * Pure-function tests for the agent renderer (#337). Uses the repo's node:test
 * convention (see socialBotRenderer.test.ts) — vitest is not a dependency here.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeCmsHtml, renderAgentDocument, buildAgentPageHtml } from "./agentRenderer";
import { buildLandingPageJsonLd } from "./landingPageContent";
import { SITE_NAME, type OgData } from "./ogResolver";
import { pool } from "@workspace/db";

test("sanitizeCmsHtml returns empty string for nullish input", () => {
  assert.equal(sanitizeCmsHtml(null), "");
  assert.equal(sanitizeCmsHtml(undefined), "");
  assert.equal(sanitizeCmsHtml(""), "");
});

test("sanitizeCmsHtml strips <script> blocks", () => {
  const out = sanitizeCmsHtml("<p>hi</p><script>alert('x')</script><p>bye</p>");
  assert.ok(!/<script/i.test(out));
  assert.ok(!out.includes("alert"));
  assert.ok(out.includes("<p>hi</p>"));
  assert.ok(out.includes("<p>bye</p>"));
});

test("sanitizeCmsHtml strips <style> blocks", () => {
  const out = sanitizeCmsHtml("<style>.x{color:red}</style><p>hi</p>");
  assert.ok(!/<style/i.test(out));
  assert.ok(out.includes("<p>hi</p>"));
});

test("sanitizeCmsHtml strips inline event handlers and javascript: urls", () => {
  const out = sanitizeCmsHtml(
    `<a href="javascript:evil()" onclick="evil()">x</a>`,
  );
  assert.ok(!/onclick/i.test(out));
  assert.ok(!/javascript:/i.test(out));
});

test("sanitizeCmsHtml preserves benign markup", () => {
  const html = '<h2>Title</h2><p>Body with <a href="/x">link</a></p>';
  assert.equal(sanitizeCmsHtml(html), html);
});

const og: OgData = {
  title: "Example Page",
  description: "A short description.",
  image: "https://example.com/og.jpg",
  ogType: "article",
  url: "https://example.com/insights/example",
};

test("renderAgentDocument produces a complete HTML document with metadata", () => {
  const doc = renderAgentDocument(og, "<h1>Body</h1>");
  assert.match(doc, /^<!DOCTYPE html>/);
  assert.ok(doc.includes("<title>Example Page</title>"));
  assert.ok(
    doc.includes('<meta name="description" content="A short description." />'),
  );
  assert.ok(doc.includes('<meta property="og:type" content="article" />'));
  assert.ok(
    doc.includes(
      '<link rel="canonical" href="https://example.com/insights/example" />',
    ),
  );
});

test("renderAgentDocument embeds the provided main content", () => {
  const doc = renderAgentDocument(og, "<h1>Custom Body</h1>");
  assert.ok(doc.includes("<main>"));
  assert.ok(doc.includes("<h1>Custom Body</h1>"));
});

test("renderAgentDocument includes primary nav and crawl pointers", () => {
  const doc = renderAgentDocument(og, "<h1>Body</h1>");
  assert.ok(doc.includes(SITE_NAME));
  assert.ok(doc.includes(">Insights</a>"));
  assert.ok(doc.includes(">Team</a>"));
  assert.ok(doc.includes("/sitemap.xml"));
  assert.ok(doc.includes("/llms.txt"));
});

test("renderAgentDocument escapes special characters in metadata", () => {
  const doc = renderAgentDocument(
    { ...og, title: 'A & B "quoted" <tag>' },
    "<h1>x</h1>",
  );
  assert.ok(doc.includes("A &amp; B"));
  assert.ok(!doc.includes("<title>A & B"));
});

test("renderAgentDocument embeds escaped JSON-LD when provided", () => {
  const doc = renderAgentDocument(og, "<h1>Body</h1>", {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: "Test </script><script>alert(1)</script>",
  });
  assert.ok(doc.includes('<script type="application/ld+json">'));
  assert.ok(!doc.includes("</script><script>alert(1)"));
  assert.ok(doc.includes("\\u003c/script>"));
});

test("buildLandingPageJsonLd emits WebPage + FAQPage graph and skips hidden blocks", () => {
  const ld = buildLandingPageJsonLd(
    {
      title: "Tribal Nations & First Nations",
      seoDescription: "Champion System",
      blocks: [
        {
          type: "faq",
          heading: "Hidden FAQ",
          hidden: true,
          items: [{ q: "Hidden?", a: "Yes" }],
        },
        {
          type: "faq",
          heading: "FAQs",
          items: [{ q: "Who is this for?", a: "U.S. Tribal Nations and Canadian First Nations." }],
        },
      ],
    },
    "https://www.synozur.com/tribal-first-nations",
    "https://www.synozur.com",
    SITE_NAME,
  );
  const graph = ld["@graph"] as Array<Record<string, unknown>>;
  assert.ok(Array.isArray(graph));
  assert.equal(graph.length, 2);
  assert.equal(graph[0]["@type"], "WebPage");
  assert.equal(graph[1]["@type"], "FAQPage");
  const faqMain = graph[1].mainEntity as Array<Record<string, unknown>>;
  assert.equal(faqMain.length, 1);
  assert.equal(faqMain[0].name, "Who is this for?");
});

test("buildAgentPageHtml renders Fit, Home, and Tribal landing page crawler HTML", async () => {
  const fitHtml = await buildAgentPageHtml("/fit");
  assert.ok(fitHtml.includes("This work requires a certain level of readiness."));
  assert.ok(fitHtml.includes("The Sprint tends to create the most value when"));
  assert.ok(fitHtml.includes("The Sprint may not be the right fit when"));
  assert.ok(fitHtml.includes("/book"));

  const homeHtml = await buildAgentPageHtml("/");
  assert.ok(homeHtml.includes("Who this is for"));
  assert.ok(homeHtml.includes("/fit"));

  const tribalHtml = await buildAgentPageHtml("/tribal-first-nations");
  assert.ok(tribalHtml.includes("Tribal Nations"));
  // If Tribal is published in this DB, both Home and Fit link to it and Tribal emits FAQPage JSON-LD
  if (tribalHtml.includes("Build trusted AI capability")) {
    assert.ok(fitHtml.includes("/tribal-first-nations"));
    assert.ok(homeHtml.includes("/tribal-first-nations"));
    assert.ok(tribalHtml.includes('"@type":"FAQPage"'));
  }
});

test.after(async () => {
  await pool.end();
});
