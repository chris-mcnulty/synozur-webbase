import { expect, test, type Page } from "@playwright/test";
import { contrastSamples, expectReadable } from "./helpers/readability";

const heading = "Plan a practical transformation with your leadership team and build lasting organizational confidence";
const html = `<h2>${heading}</h2>
<p>Explore a practical roadmap with <strong>clear priorities</strong> and <em>measurable outcomes</em>.</p>
<p><a href="/method">Read our approach</a> before your conversation.</p>
<ul><li>Align the leadership team</li><li>Choose the next step</li></ul>
<ol><li>Review the plan</li></ol><blockquote>Start with shared understanding.</blockquote>`;

const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const img = (name: string) => ({ url: `https://images.example.test/${name}.png`, alt: `${name} photo` });
const buttons = [{ label: "Start a conversation", href: "/contact" },
  { label: "See the method", href: "/method", variant: "secondary" as const }];
const journeySteps = [
  { code: "P1", title: "Discover", description: "Understand where the organization stands today." },
  { title: "Design", description: "Shape a practical roadmap with the leadership team." },
  { title: "Deliver", description: "Put the plan into action with clear ownership." },
];
const collectionItems = (prefix: string) => [
  { kind: "post", title: `${prefix} insight`, description: `A ${prefix} article about practical change.`,
    imageUrl: "", url: "/insights/example", external: false, typeLabel: "Insight" },
  { kind: "external", title: `${prefix} outside reading`, description: "An external perspective.",
    imageUrl: "", url: "https://example.test/outside", external: true, typeLabel: "Article" },
];

// The remaining landing block types (beyond hero, richText, cardGrid and cta),
// with each theme variant that changes text or surface colors. Gallery
// collections are left out: their text sits on a photo, which a solid-surface
// contrast check cannot measure.
const EXTRA_BLOCKS = [
  { type: "splitHero", eyebrow: "Split hero eyebrow", title: "Lead a confident transformation with a team that shares the plan",
    subtitle: "Split hero subtitle about clear priorities.", buttons, image: img("split-hero") },
  { type: "mediaText", theme: "tint", eyebrow: "Tinted media eyebrow", heading: "Tinted media section",
    bodyHtml: "<p>Tinted body with a <a href=\"/method\">method link</a>.</p><ul><li>Tinted list item</li></ul>",
    image: img("media-tint"), imageSide: "left", buttons },
  { type: "mediaText", theme: "dark", eyebrow: "Dark media eyebrow", heading: "Dark media section",
    bodyHtml: "<p>Dark body with <strong>bold words</strong>.</p>", image: img("media-dark"), buttons },
  { type: "mediaText", theme: "light", heading: "Light media section",
    bodyHtml: "<p>Light body with <em>emphasis</em>.</p>", image: img("media-light"), buttons },
  { type: "governanceDiagram", eyebrow: "Governance eyebrow", heading: "Governance diagram section",
    intro: "Governance intro text.", inputs: ["Strategy", "Data"], steps: journeySteps,
    feedbackLabel: "Feedback loop label", guardrailsLabel: "Guardrails label",
    guardrails: ["Ethics", "Security", "Privacy", "Compliance"], caption: "Governance caption." },
  { type: "rolesEcosystem", eyebrow: "Roles eyebrow", heading: "Roles ecosystem section", intro: "Roles intro text.",
    centerLabel: "Center label", centerDescription: "Center description.",
    roles: journeySteps.map((s) => ({ title: `${s.title} role`, description: s.description })), caption: "Roles caption." },
  { type: "methodJourney", theme: "dark", eyebrow: "Dark journey eyebrow", heading: "Dark journey section",
    intro: "Dark journey intro.", steps: journeySteps, throughline: "Dark journey throughline." },
  { type: "methodJourney", theme: "light", eyebrow: "Light journey eyebrow", heading: "Light journey section",
    intro: "Light journey intro.", steps: journeySteps, throughline: "Light journey throughline." },
  { type: "cardGrid", cardStyle: "statistic", heading: "Statistic section", intro: "Figures that matter.", cards: [
    { code: "73%", title: "of leaders moved budget to AI this year.", source: "Example survey 2026", level: "Advanced" },
    { code: "3.1x", title: "return on governed AI programs.", description: "Compared with ungoverned pilots.",
      source: "Example study", url: "/method" },
    { code: "$4.2M", title: "average annual AI spend at scale.", source: "Example report", url: "https://example.test/report" },
  ] },
  { type: "imageDivider", image: img("divider"), height: "sm", caption: "Image divider caption." },
  { type: "image", url: "https://images.example.test/figure.png", alt: "Figure", caption: "Image block caption." },
  { type: "faq", heading: "FAQ section", items: [{ q: "FAQ question?", a: "FAQ answer text." }] },
  { type: "collection", key: "cards-fixture", heading: "Card collection section", intro: "Card collection intro.",
    variant: "insights", viewAll: { enabled: true, label: "View all Insights", url: "/insights" },
    layout: "cards", items: [], resolvedItems: collectionItems("Card").filter((item) => !item.external) },
  { type: "collection", key: "list-fixture", heading: "List collection section", intro: "List collection intro.",
    layout: "list", items: [], resolvedItems: collectionItems("List") },
];
// Text that identifies the section (or figure) each extra block renders.
const SECTION_MARKERS = [
  "Split hero eyebrow", "Statistic section", "Tinted media section", "Dark media section", "Light media section",
  "Governance diagram section", "Roles ecosystem section", "Dark journey section", "Light journey section",
  "Image divider caption.", "Image block caption.", "FAQ section", "Card collection section", "List collection section",
];

/** Check every visible element that directly holds text in the section. */
async function expectSectionReadable(page: Page, marker: string) {
  const section = page.locator("main section, main figure").filter({ hasText: marker }).last();
  await section.scrollIntoViewIfNeeded();
  // Revealed items fade in; measure them only once fully shown.
  for (const item of await section.locator("li[style*='opacity']").all()) {
    await item.scrollIntoViewIfNeeded();
    await expect(item).toHaveCSS("opacity", "1");
  }
  const count = await section.evaluate((root) => {
    root.querySelectorAll("[data-readability-probe]").forEach((el) => el.removeAttribute("data-readability-probe"));
    let n = 0;
    for (const el of [root, ...root.querySelectorAll("*")]) {
      const ownText = [...el.childNodes].some((c) => c.nodeType === Node.TEXT_NODE && c.textContent!.trim());
      const style = getComputedStyle(el);
      if (!ownText || style.visibility === "hidden" || el.getClientRects().length === 0) continue;
      el.setAttribute("data-readability-probe", "");
      n++;
    }
    return n;
  });
  expect(count, `text found in "${marker}"`).toBeGreaterThan(0);
  await expectReadable(section.locator("[data-readability-probe]"));
}

async function fixture(page: Page, theme: "light" | "dark") {
  const forbidden: string[] = [];
  await page.addInitScript((theme) => localStorage.setItem("synozur-theme", theme), theme);
  // No real calendar is loaded, and no API request can escape to live data.
  await page.route("https://calendar.example.test/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<p>Inert calendar fixture</p>" }));
  await page.route("https://images.example.test/**", (route) =>
    route.fulfill({ contentType: "image/png", body: PIXEL }));
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if ((request.method() !== "GET" && !["/api/traffic/collect", "/api/metrics/cwv", "/api/csp/report"].includes(path))
      || /bookings.*(appointments|slots|services|graph)/.test(path)) forbidden.push(`${request.method()} ${path}`);
    let json: unknown = { items: [] };
    if (path === "/api/auth/session") json = { signedIn: false, user: null };
    if (path === "/api/site-settings") json = { siteTheme: "cosmic", bookingsRenderMode: "iframe" };
    if (path === "/api/landing-pages/readability-fixture") json = {
      id: "readability-fixture", slug: "readability-fixture", title: heading, status: "published",
      blocks: [
        { type: "hero", title: heading, theme: "nebula" },
        { type: "richText", heading: "Your next steps", bodyHtml: html },
        { type: "cardGrid", heading: "Resources", cards: [
          { code: "R-01", title: "Leadership alignment guide", description: "A short guide to shared priorities.",
            source: "Synozur", url: "/method", level: "Beginner" },
          { code: "R-02", title: "External reading", description: "An outside perspective.",
            source: "Example", url: "https://example.test/reading", level: "Intermediate" },
          { code: "R-03", title: "Operating model deep dive", description: "Detailed design choices.",
            source: "Synozur", url: "/method", level: "Advanced" },
          { code: "R-04", title: "Team workshop kit", description: "Materials for any team.",
            source: "Synozur", url: "/method", level: "All levels" },
        ] },
        { type: "cta", theme: "light", body: "A heading is optional; your next step is not.",
          buttons: [{ label: "Explore the method", href: "/method" }] },
        ...EXTRA_BLOCKS,
      ],
    };
    if (path === "/api/bookings/readability-fixture") json = {
      id: "readability-fixture", slug: "readability-fixture", title: heading,
      teaser: "A focused conversation about your next steps.", descriptionHtml: html,
      embedUrl: "https://calendar.example.test/inert", msBusinessId: null, active: true,
    };
    await route.fulfill({ json });
  });
  return () => expect(forbidden, "No writes, appointment creation, or Graph requests").toEqual([]);
}

async function assertLayout(page: Page, mobile: boolean, expectedHeadings: number) {
  const headings = page.locator("main h1, main .prose h2");
  expect(await headings.count()).toBe(expectedHeadings);
  for (const heading of await headings.all()) {
    await expect(heading).toBeVisible();
    const bounds = await heading.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(el);
      return { left: rect.left, right: rect.right, width: window.innerWidth,
        fits: el.scrollWidth <= el.clientWidth + 1, lines: range.getClientRects().length };
    });
    expect(bounds.left).toBeGreaterThanOrEqual(0);
    expect(bounds.right).toBeLessThanOrEqual(bounds.width + 1);
    expect(bounds.fits).toBe(true);
    if (mobile) expect(bounds.lines).toBeGreaterThan(1);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // The utility strip and main navigation must remain stacked, not overlap.
  const header = await page.locator("header").boundingBox();
  const utility = await page.getByRole("button", { name: /Switch to .* mode/ }).locator("..").boundingBox();
  const rem = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
  expect(header).not.toBeNull();
  expect(utility).not.toBeNull();
  expect(Math.abs(utility!.y + utility!.height - header!.y)).toBeLessThanOrEqual(1);
  expect(header!.height).toBeCloseTo(4 * rem + 1, 0);
  if (mobile) await expect(page.getByTestId("header-search-button")).toBeHidden();
  else await expect(page.getByTestId("header-search-button")).toBeVisible();
}

for (const mobile of [false, true]) {
  for (const initial of ["light", "dark"] as const) {
    for (const kind of ["landing", "booking"] as const) {
      test(`${kind}: ${mobile ? "mobile" : "desktop"}, ${initial} and theme switching`, async ({ page }) => {
        await page.setViewportSize(mobile ? { width: 375, height: 812 } : { width: 1440, height: 1000 });
        const assertSafe = await fixture(page, initial);
        await page.goto(kind === "landing" ? "/readability-fixture" : "/start/readability-fixture");
        // The first prose block is the richText (or booking description);
        // a mediaText section further down the landing fixture has its own.
        const prose = page.locator("main .prose").first();
        await expect(prose).toBeVisible();
        await expect(prose.locator("p")).toHaveCount(2);
        await expect(prose.locator("li")).toHaveCount(3);
        await expect(prose.locator("a")).toHaveAttribute("href", "/method");
        const content = await prose.innerHTML();
        const other = initial === "light" ? "dark" : "light";
        const colors: string[] = [];
        for (const theme of [initial, other, initial]) {
          if (theme !== initial || colors.length === 2) {
            await page.getByRole("button", { name: `Switch to ${theme} mode` }).click();
          }
          await expect(page.locator("html")).toHaveClass(theme === "dark" ? /dark/ : /^(?!.*\bdark\b).*$/);
          // Wait for color transitions, without hiding a contrast regression.
          await page.waitForTimeout(350);
          await expectReadable(prose.locator("h2, p, strong, em, a, li, blockquote"));
          colors.push((await contrastSamples(prose.locator("p").first()))[0].color);
          await assertLayout(page, mobile, kind === "landing" ? 3 : 2);
          await expect(prose).toHaveJSProperty("innerHTML", content);
          if (kind === "landing") {
            await expect(page.getByRole("link", { name: "View all Insights", exact: true })).toHaveAttribute("href", "/insights");
            const cta = page.locator("section").filter({ hasText: "A heading is optional;" });
            await expect(cta.locator("h2")).toHaveCount(0);
            await expect(cta.getByRole("link", { name: "Explore the method" })).toHaveAttribute("href", "/method");
            await expectReadable(cta.locator("p"));
            // Resource cards: the "Open" label, title, description and source.
            const cards = page.locator("section").filter({ has: page.getByRole("heading", { name: "Resources" }) }).locator("li");
            await expect(cards).toHaveCount(4);
            // Cards fade in on first view; on mobile they stack, so visit each one.
            for (const card of await cards.all()) {
              await card.scrollIntoViewIfNeeded();
              await expect(card).toHaveCSS("opacity", "1");
            }
            await expect(cards.getByTestId("card-open-label")).toHaveCount(4);
            // Standard cards keep the small code label, never the statistic figure.
            await expect(cards.getByTestId("card-statistic")).toHaveCount(0);
            // Level badges (each known level plus the fallback style) must pass AA.
            await expect(cards.getByTestId("card-level-badge")).toHaveCount(4);
            await expectReadable(cards.getByTestId("card-level-badge"));
            await expectReadable(cards.locator('[data-testid="card-open-label"], h3, p, .justify-between > span:first-child'));
            // Statistic-style card grid: big highlighted figures that fit their cards.
            const statSection = page.locator("section[data-card-style='statistic']");
            const stats = statSection.getByTestId("card-statistic");
            await expect(stats).toHaveText(["73%", "3.1x", "$4.2M"]);
            for (const card of await statSection.locator("li").all()) {
              await card.scrollIntoViewIfNeeded();
              await expect(card).toHaveCSS("opacity", "1");
            }
            for (const stat of await stats.all()) {
              const m = await stat.evaluate((el) => {
                const card = el.closest("li")!.getBoundingClientRect();
                const r = el.getBoundingClientRect();
                return { size: parseFloat(getComputedStyle(el).fontSize), fits: el.scrollWidth <= el.clientWidth + 1,
                  inside: r.left >= card.left - 1 && r.right <= card.right + 1 };
              });
              expect(m.size).toBeGreaterThanOrEqual(32);
              expect(m.fits && m.inside).toBe(true);
            }
            await expectReadable(stats);
            await expect(statSection.getByTestId("card-statistic-source")).toHaveCount(3);
            await expect(statSection.getByTestId("card-level-badge")).toHaveCount(1);
            await expect(statSection.getByTestId("card-open-label")).toHaveCount(2);
            await expect(statSection.getByRole("link")).toHaveCount(2);
            // Every other block type: all visible text in each section.
            for (const marker of SECTION_MARKERS) await expectSectionReadable(page, marker);
            // Return to the top so the header (hidden on scroll) is clickable again.
            await page.evaluate(() => window.scrollTo(0, 0));
            await page.waitForTimeout(350);
          } else {
            await expect(page.getByTestId("booking-embed").locator("iframe")).toHaveAttribute("src", "https://calendar.example.test/inert");
          }
        }
        expect(colors[0]).not.toBe(colors[1]);
        expect(colors[2]).toBe(colors[0]);
        assertSafe();
      });
    }
  }
}

test("contrast guard detects the original white-on-white failure", async ({ page }) => {
  await fixture(page, "light");
  await page.goto("/readability-fixture");
  const paragraph = page.locator("main .prose p").first();
  await expect(paragraph).toBeVisible();
  await paragraph.evaluate((el) => { el.style.color = "#fff"; el.style.backgroundColor = "#fff"; });
  expect((await contrastSamples(paragraph))[0].ratio).toBe(1);
});
