import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * Automated regression suite for Resources listing routes (B037 follow-up):
 * - Query-string & filter/search state updates on /library, /white-papers,
 *   /videos, /webinars, /case-studies, /insights, /search, /items, and /workshops
 * - Keyboard reachability and aria-pressed / aria-expanded semantics on filter
 *   pills, reset controls, pagination / load-more, Events past-events accordion,
 *   and Polaris podcast playback controls (/polaris)
 * - Card layout invariants (16:9 webinar cards, fallback rendering without broken imgs)
 * - Zero horizontal overflow at 375px and 1280px in light and dark themes
 */

async function activateWithKeyboard(locator: Locator, key: "Enter" | "Space" = "Enter") {
  await locator.focus();
  await expect(locator).toBeFocused();
  await locator.page().keyboard.press(key);
}

async function setTheme(page: Page, theme: "light" | "dark") {
  await page.addInitScript((t) => {
    try {
      localStorage.setItem("synozur-theme", t);
    } catch {}
  }, theme);
  await page.emulateMedia({ colorScheme: theme });
}

test.describe("Resources query-string filters, keyboard access, and semantics", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("/library: query-string filters, search, aria-pressed, history, and keyboard pagination", async ({
    page,
  }) => {
    const items = Array.from({ length: 15 }, (_, idx) => {
      const n = idx + 1;
      const isWhitePaper = n % 2 === 1;
      return {
        id: `lib-${n}`,
        slug: `lib-item-${n}`,
        type: isWhitePaper ? "white_paper" : "webinar",
        title: isWhitePaper ? `Library White Paper ${n}` : `Library Webinar ${n}`,
        description: `Deterministic fixture item ${n}.`,
        heroImage: "",
        pillar: isWhitePaper ? "strategic" : "technology",
        tags: [isWhitePaper ? "strategy" : "ai"],
        url: `/library/lib-item-${n}`,
        publishedAt: "2026-02-01",
        featured: false,
      };
    });

    await page.route("**/api/collateral*", async (route) => {
      const params = new URL(route.request().url()).searchParams;
      const types = (params.get("type") ?? "").split(",").filter(Boolean);
      const pillars = (params.get("pillar") ?? "").split(",").filter(Boolean);
      const q = (params.get("q") ?? "").trim().toLowerCase();
      const pageNum = Math.max(1, parseInt(params.get("page") ?? "1", 10) || 1);
      const pageSize = Math.max(1, parseInt(params.get("pageSize") ?? "12", 10) || 12);

      const filtered = items.filter(
        (item) =>
          (!types.length || types.includes(item.type)) &&
          (!pillars.length || pillars.includes(item.pillar)) &&
          (!q || item.title.toLowerCase().includes(q)),
      );
      const slice = filtered.slice((pageNum - 1) * pageSize, pageNum * pageSize);
      await route.fulfill({
        json: { items: slice, total: filtered.length, page: pageNum, pageSize },
      });
    });

    await page.goto("/library", { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: "Library White Paper 1", exact: true })).toBeVisible();
    await page.evaluate(() => {
      document.documentElement.dataset.sameDoc = "library";
    });

    // Fallback card without heroImage should not render broken <img> elements.
    await expect(page.locator('[data-testid="library-results-region"] img')).toHaveCount(0);

    // Filter pill keyboard activation + aria-pressed + URL query string.
    const whitePaperPill = page.getByRole("button", { name: "WHITE PAPER", exact: true });
    const techPillarPill = page.getByRole("button", {
      name: "Technology Transformation",
      exact: true,
    });
    await expect(whitePaperPill).toHaveAttribute("aria-pressed", "false");
    await activateWithKeyboard(whitePaperPill, "Enter");
    await expect(page).toHaveURL(/type=white_paper/);
    await expect(whitePaperPill).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("heading", { name: "Library White Paper 1", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Library Webinar 2", exact: true })).toHaveCount(0);

    // History back / forward preserves same document and pressed state.
    await page.goBack();
    await expect(page).toHaveURL(/\/library$/);
    await expect(whitePaperPill).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByRole("heading", { name: "Library Webinar 2", exact: true })).toBeVisible();

    await page.goForward();
    await expect(page).toHaveURL(/type=white_paper/);
    await expect(whitePaperPill).toHaveAttribute("aria-pressed", "true");

    // Combining with a pillar that yields 0 matches, then keyboard reset.
    await activateWithKeyboard(techPillarPill, "Space");
    await expect(page).toHaveURL(/pillar=technology/);
    await expect(techPillarPill).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText("No items match these filters.")).toBeVisible();

    const clearFiltersBtn = page.getByRole("button", { name: "Clear filters", exact: true });
    await activateWithKeyboard(clearFiltersBtn, "Enter");
    await expect(page).toHaveURL(/\/library$/);
    await expect(whitePaperPill).toHaveAttribute("aria-pressed", "false");
    await expect(techPillarPill).toHaveAttribute("aria-pressed", "false");

    // Search query-string update and Clear button.
    const searchInput = page.getByRole("searchbox", { name: "Search the library" });
    await searchInput.fill("Webinar 10");
    await searchInput.press("Enter");
    await expect(page).toHaveURL(/q=Webinar\+10|q=Webinar%2010/);
    await expect(page.getByRole("heading", { name: "Library Webinar 10", exact: true })).toBeVisible();

    await activateWithKeyboard(page.getByRole("button", { name: "Clear", exact: true }), "Enter");
    await expect(page).toHaveURL(/\/library$/);

    // Keyboard pagination updates ?page=2 and moves focus to the results region.
    const nextBtn = page.getByRole("button", { name: "Next", exact: true });
    await activateWithKeyboard(nextBtn, "Enter");
    await expect(page).toHaveURL(/page=2/);
    await expect(page.getByText("Page 2 of 2")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Library White Paper 13", exact: true })).toBeVisible();
    await expect(page.getByTestId("library-results-region")).toBeFocused();

    const prevBtn = page.getByRole("button", { name: "Previous", exact: true });
    await activateWithKeyboard(prevBtn, "Enter");
    await expect(page).toHaveURL(/\/library$/);
    await expect(page.getByText("Page 1 of 2")).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-same-doc", "library");
  });

  test("/white-papers: query-string filters, search, aria-pressed, empty reset, and keyboard pagination", async ({
    page,
  }) => {
    const items = Array.from({ length: 14 }, (_, idx) => {
      const n = idx + 1;
      const docType = n <= 12 ? "whitepaper" : "ebook";
      return {
        id: `wp-${n}`,
        slug: `wp-item-${n}`,
        title: docType === "ebook" ? `Cloud eBook ${n}` : `Transformation White Paper ${n}`,
        subtitle: "Research",
        shortDescription: `Summary for item ${n}.`,
        docType,
        heroImage: null,
        heroImageAlt: null,
        tags: ["ai"],
        publishedAt: "2026-01-15T00:00:00Z",
      };
    });

    await page.route("**/api/white-papers*", async (route) => {
      const params = new URL(route.request().url()).searchParams;
      const docType = params.get("docType") ?? "";
      const q = (params.get("q") ?? "").trim().toLowerCase();
      const pageNum = Math.max(1, parseInt(params.get("page") ?? "1", 10) || 1);
      const pageSize = Math.max(1, parseInt(params.get("pageSize") ?? "12", 10) || 12);

      const filtered = items.filter(
        (item) =>
          (!docType || item.docType === docType) &&
          (!q || item.title.toLowerCase().includes(q)),
      );
      const slice = filtered.slice((pageNum - 1) * pageSize, pageNum * pageSize);
      await route.fulfill({
        json: { items: slice, total: filtered.length, page: pageNum, pageSize },
      });
    });

    await page.goto("/white-papers", { waitUntil: "networkidle" });
    await expect(page.getByTestId("card-white-paper-wp-item-1")).toBeVisible();
    await page.evaluate(() => {
      document.documentElement.dataset.sameDoc = "white-papers";
    });

    const allPill = page.getByTestId("filter-wp-all");
    const ebookPill = page.getByTestId("filter-wp-ebook");
    const guidePill = page.getByTestId("filter-wp-guide");

    await expect(allPill).toHaveAttribute("aria-pressed", "true");
    await expect(ebookPill).toHaveAttribute("aria-pressed", "false");

    await activateWithKeyboard(ebookPill, "Enter");
    await expect(page).toHaveURL(/docType=ebook/);
    await expect(ebookPill).toHaveAttribute("aria-pressed", "true");
    await expect(allPill).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByTestId("card-white-paper-wp-item-13")).toBeVisible();
    await expect(page.getByTestId("card-white-paper-wp-item-1")).toHaveCount(0);

    // Back/forward history reactivity.
    await page.goBack();
    await expect(page).toHaveURL(/\/white-papers$/);
    await expect(allPill).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("card-white-paper-wp-item-1")).toBeVisible();

    // Empty state reset button via keyboard.
    await activateWithKeyboard(guidePill, "Space");
    await expect(page).toHaveURL(/docType=guide/);
    await expect(guidePill).toHaveAttribute("aria-pressed", "true");
    const emptyReset = page.getByTestId("filter-wp-reset-empty");
    await expect(emptyReset).toBeVisible();
    await activateWithKeyboard(emptyReset, "Enter");
    await expect(page).toHaveURL(/\/white-papers$/);
    await expect(allPill).toHaveAttribute("aria-pressed", "true");

    // Search + toolbar Clear button.
    const searchInput = page.locator("#wp-search");
    await searchInput.fill("Cloud");
    await searchInput.press("Enter");
    await expect(page).toHaveURL(/q=Cloud/);
    await expect(page.getByTestId("card-white-paper-wp-item-13")).toBeVisible();
    await activateWithKeyboard(page.getByTestId("filter-wp-clear"), "Enter");
    await expect(page).toHaveURL(/\/white-papers$/);

    // Keyboard pagination.
    await activateWithKeyboard(page.getByRole("button", { name: "Next", exact: true }), "Enter");
    await expect(page).toHaveURL(/page=2/);
    await expect(page.getByText("Page 2 of 2")).toBeVisible();
    await expect(page.getByTestId("card-white-paper-wp-item-13")).toBeVisible();
    await activateWithKeyboard(page.getByRole("button", { name: "Previous", exact: true }), "Enter");
    await expect(page).toHaveURL(/\/white-papers$/);
    await expect(page.locator("html")).toHaveAttribute("data-same-doc", "white-papers");
  });

  test("/videos: query-string category filters, search, aria-pressed, empty reset, and keyboard pagination", async ({
    page,
  }) => {
    const items = Array.from({ length: 14 }, (_, idx) => {
      const n = idx + 1;
      const category = n <= 12 ? "interview" : "demo";
      return {
        id: `vid-${n}`,
        slug: `vid-item-${n}`,
        title: category === "demo" ? `Product Demo ${n}` : `Leadership Interview ${n}`,
        shortDescription: `Video description ${n}.`,
        category,
        thumbnailUrl: null,
        heroImage: null,
        heroImageAlt: null,
        videoUrl: "https://example.com/video",
        tags: [category],
        publishedAt: "2026-01-20T00:00:00Z",
        recordedAt: null,
      };
    });

    await page.route("**/api/videos*", async (route) => {
      const params = new URL(route.request().url()).searchParams;
      const category = params.get("category") ?? "";
      const q = (params.get("q") ?? "").trim().toLowerCase();
      const pageNum = Math.max(1, parseInt(params.get("page") ?? "1", 10) || 1);
      const pageSize = Math.max(1, parseInt(params.get("pageSize") ?? "12", 10) || 12);

      const filtered = items.filter(
        (item) =>
          (!category || item.category === category) &&
          (!q || item.title.toLowerCase().includes(q)),
      );
      const slice = filtered.slice((pageNum - 1) * pageSize, pageNum * pageSize);
      await route.fulfill({
        json: { items: slice, total: filtered.length, page: pageNum, pageSize },
      });
    });

    await page.goto("/videos", { waitUntil: "networkidle" });
    await expect(page.getByTestId("card-video-vid-item-1")).toBeVisible();
    await page.evaluate(() => {
      document.documentElement.dataset.sameDoc = "videos";
    });

    const allPill = page.getByTestId("filter-video-all");
    const demoPill = page.getByTestId("filter-video-demo");
    const clipPill = page.getByTestId("filter-video-clip");

    await expect(allPill).toHaveAttribute("aria-pressed", "true");
    await activateWithKeyboard(demoPill, "Enter");
    await expect(page).toHaveURL(/category=demo/);
    await expect(demoPill).toHaveAttribute("aria-pressed", "true");
    await expect(allPill).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByTestId("card-video-vid-item-13")).toBeVisible();
    await expect(page.getByTestId("card-video-vid-item-1")).toHaveCount(0);

    // History navigation.
    await page.goBack();
    await expect(page).toHaveURL(/\/videos$/);
    await expect(allPill).toHaveAttribute("aria-pressed", "true");

    // Empty category + keyboard reset.
    await activateWithKeyboard(clipPill, "Space");
    await expect(page).toHaveURL(/category=clip/);
    await expect(clipPill).toHaveAttribute("aria-pressed", "true");
    await activateWithKeyboard(page.getByTestId("filter-video-reset-empty"), "Enter");
    await expect(page).toHaveURL(/\/videos$/);
    await expect(allPill).toHaveAttribute("aria-pressed", "true");

    // Search + Clear.
    const searchInput = page.locator("#videos-search");
    await searchInput.fill("Demo");
    await searchInput.press("Enter");
    await expect(page).toHaveURL(/q=Demo/);
    await expect(page.getByTestId("card-video-vid-item-13")).toBeVisible();
    await activateWithKeyboard(page.getByTestId("filter-video-clear"), "Enter");
    await expect(page).toHaveURL(/\/videos$/);

    // Keyboard pagination.
    await activateWithKeyboard(page.getByRole("button", { name: "Next", exact: true }), "Enter");
    await expect(page).toHaveURL(/page=2/);
    await expect(page.getByText("Page 2 of 2")).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-same-doc", "videos");
  });

  test("/webinars: query-string topic/search filters, 16:9 card ratio, reset, and pagination", async ({
    page,
  }) => {
    const items = Array.from({ length: 11 }, (_, idx) => {
      const n = idx + 1;
      const isCopilot = n % 2 === 0;
      return {
        id: `web-${n}`,
        slug: `webinar-item-${n}`,
        title: isCopilot ? `Copilot Adoption Webinar ${n}` : `Governance Strategy Webinar ${n}`,
        shortDescription: `Recorded webinar session ${n}.`,
        category: "webinar",
        thumbnailUrl: null,
        heroImage: null,
        heroImageAlt: null,
        videoUrl: "https://example.com/webinar",
        tags: [isCopilot ? "copilot" : "governance"],
        publishedAt: "2026-03-10T00:00:00Z",
        recordedAt: null,
      };
    });

    await page.route("**/api/videos*", async (route) => {
      const params = new URL(route.request().url()).searchParams;
      expect(params.get("category")).toBe("webinar");
      const tag = (params.get("tag") ?? "").trim().toLowerCase();
      const q = (params.get("q") ?? "").trim().toLowerCase();
      const pageNum = Math.max(1, parseInt(params.get("page") ?? "1", 10) || 1);
      const pageSize = Math.max(1, parseInt(params.get("pageSize") ?? "9", 10) || 9);

      const filtered = items.filter(
        (item) =>
          (!tag || item.tags.some((t) => t.toLowerCase().includes(tag))) &&
          (!q || item.title.toLowerCase().includes(q)),
      );
      const slice = filtered.slice((pageNum - 1) * pageSize, pageNum * pageSize);
      await route.fulfill({
        json: { items: slice, total: filtered.length, page: pageNum, pageSize },
      });
    });

    await page.goto("/webinars", { waitUntil: "networkidle" });
    const firstCard = page.getByTestId("card-video-webinar-item-1");
    await expect(firstCard).toBeVisible();
    await page.evaluate(() => {
      document.documentElement.dataset.sameDoc = "webinars";
    });

    // Verify webinar card thumbnail container preserves 16:9 aspect ratio (B037 regression guard).
    const mediaBox = await firstCard.locator(".aspect-video").boundingBox();
    expect(mediaBox, "webinar card should have a 16:9 media container").not.toBeNull();
    const ratio = mediaBox!.width / mediaBox!.height;
    expect(Math.abs(ratio - 16 / 9), `expected 16:9 ratio (~1.778), got ${ratio.toFixed(3)}`).toBeLessThan(0.05);

    // Topic filter updates ?topic= and refetches.
    const topicInput = page.locator("#webinars-topic");
    await topicInput.fill("copilot");
    await expect(page).toHaveURL(/topic=copilot/);
    await expect(page.getByTestId("card-video-webinar-item-2")).toBeVisible();
    await expect(page.getByTestId("card-video-webinar-item-1")).toHaveCount(0);

    // Search filter updates ?q= alongside topic and shows empty state when unmatched.
    const searchInput = page.locator("#webinars-search");
    await searchInput.fill("nonexistent-term");
    await searchInput.press("Enter");
    await expect(page).toHaveURL(/topic=copilot/);
    await expect(page).toHaveURL(/q=nonexistent-term/);

    // Keyboard reset from empty state restores all webinars.
    const emptyReset = page.getByTestId("filter-webinars-reset-empty");
    await expect(emptyReset).toBeVisible();
    await activateWithKeyboard(emptyReset, "Enter");
    await expect(page).toHaveURL(/\/webinars$/);
    await expect(firstCard).toBeVisible();

    // Keyboard pagination.
    await activateWithKeyboard(page.getByRole("button", { name: "Next", exact: true }), "Enter");
    await expect(page).toHaveURL(/page=2/);
    await expect(page.getByText("Page 2 of 2")).toBeVisible();
    await expect(page.getByTestId("card-video-webinar-item-10")).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-same-doc", "webinars");
  });

  test("/case-studies: query-string filters, aria-pressed, history, empty state reset, and keyboard controls", async ({
    page,
  }) => {
    const studies = [
      {
        id: "cs-1",
        slug: "alpha-energy",
        title: "Alpha Energy Cloud Modernization",
        client: "Alpha Energy",
        clientLabel: "Global Energy",
        industry: "Energy",
        established: null,
        tag: "Cloud",
        headline: "40% faster delivery",
        summary: "Modernized core platform.",
        heroImage: "",
        clientLogo: null,
        challenge: "",
        approach: "",
        outcome: "",
        metrics: [],
        quote: null,
        serviceId: null,
        solutionId: null,
        status: "published",
        publishedAt: null,
        unpublishedAt: null,
        featured: false,
        featuredRank: null,
        seoTitle: null,
        seoDescription: null,
        ogImage: null,
        active: true,
        atAGlance: null,
        whatWeDid: null,
        whyItWorked: null,
        sourceId: null,
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
      },
      {
        id: "cs-2",
        slug: "beta-health",
        title: "Beta Health AI Governance",
        client: "Beta Health",
        clientLabel: "Regional Healthcare",
        industry: "Healthcare",
        established: null,
        tag: "AI",
        headline: "3x adoption speed",
        summary: "Rolled out AI governance.",
        heroImage: "",
        clientLogo: null,
        challenge: "",
        approach: "",
        outcome: "",
        metrics: [],
        quote: null,
        serviceId: null,
        solutionId: null,
        status: "published",
        publishedAt: null,
        unpublishedAt: null,
        featured: false,
        featuredRank: null,
        seoTitle: null,
        seoDescription: null,
        ogImage: null,
        active: true,
        atAGlance: null,
        whatWeDid: null,
        whyItWorked: null,
        sourceId: null,
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
      },
    ];

    await page.route("**/api/case-studies*", async (route) => {
      await route.fulfill({ json: { items: studies } });
    });

    await page.goto("/case-studies", { waitUntil: "networkidle" });
    await expect(page.getByTestId("case-study-count")).toHaveText("Showing 2 of 2 case studies");
    await page.evaluate(() => {
      document.documentElement.dataset.sameDoc = "case-studies";
    });

    const industryAll = page.getByTestId("filter-industry-all");
    const industryEnergy = page.getByTestId("filter-industry-energy");
    const industryHealthcare = page.getByTestId("filter-industry-healthcare");
    const tagAi = page.getByTestId("filter-tag-ai");

    await expect(industryAll).toHaveAttribute("aria-pressed", "true");
    await expect(industryEnergy).toHaveAttribute("aria-pressed", "false");

    await activateWithKeyboard(industryEnergy, "Enter");
    await expect(page).toHaveURL(/industry=Energy/);
    await expect(industryEnergy).toHaveAttribute("aria-pressed", "true");
    await expect(industryAll).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByTestId("case-study-count")).toHaveText("Showing 1 of 2 case studies");
    await expect(page.getByRole("heading", { name: "Alpha Energy Cloud Modernization" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Beta Health AI Governance" })).toHaveCount(0);

    // Browser back / forward preserves same document and filter state.
    await page.goBack();
    await expect(page).toHaveURL(/\/case-studies$/);
    await expect(industryAll).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("case-study-count")).toHaveText("Showing 2 of 2 case studies");

    await page.goForward();
    await expect(page).toHaveURL(/industry=Energy/);
    await expect(industryEnergy).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("case-study-count")).toHaveText("Showing 1 of 2 case studies");

    // Combine with non-matching service tag -> URL has both params, empty state + history + keyboard reset.
    await activateWithKeyboard(tagAi, "Space");
    await expect(page).toHaveURL(/industry=Energy/);
    await expect(page).toHaveURL(/service=AI/);
    await expect(tagAi).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("case-study-empty")).toBeVisible();

    await page.goBack();
    await expect(page).toHaveURL(/industry=Energy$/);
    await expect(tagAi).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByRole("heading", { name: "Alpha Energy Cloud Modernization" })).toBeVisible();

    await page.goForward();
    await expect(page).toHaveURL(/service=AI/);
    await expect(page.getByTestId("case-study-empty")).toBeVisible();

    await activateWithKeyboard(page.getByTestId("filter-reset-empty"), "Enter");
    await expect(page).toHaveURL(/\/case-studies$/);
    await expect(industryAll).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("case-study-count")).toHaveText("Showing 2 of 2 case studies");
    await expect(page.locator("html")).toHaveAttribute("data-same-doc", "case-studies");

    // Direct navigation to a shared filtered URL restores both filters.
    await page.goto("/case-studies?industry=Healthcare&service=AI", {
      waitUntil: "domcontentloaded",
    });
    await expect(industryHealthcare).toHaveAttribute("aria-pressed", "true");
    await expect(tagAi).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("case-study-count")).toHaveText("Showing 1 of 2 case studies");
    await expect(page.getByRole("heading", { name: "Beta Health AI Governance" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Alpha Energy Cloud Modernization" })).toHaveCount(0);
  });

  test("/insights: query-string category/search/page sync, history, aria-pressed, and keyboard pagination", async ({
    page,
  }) => {
    const categories = [
      { id: 1, name: "AI Strategy", slug: "ai-strategy" },
      { id: 2, name: "Leadership", slug: "leadership" },
    ];
    const posts = Array.from({ length: 14 }, (_, idx) => {
      const n = idx + 1;
      const isAi = n <= 13;
      return {
        id: n,
        slug: `insight-post-${n}`,
        title: isAi ? `AI Operating Model Part ${n}` : `Executive Leadership Brief ${n}`,
        subtitle: null,
        excerpt: `Excerpt for insight ${n}.`,
        heroImageUrl: null,
        publishedAt: "2026-02-15T00:00:00Z",
        categories: [isAi ? categories[0] : categories[1]],
      };
    });

    await page.route("**/api/cms/categories*", async (route) => {
      await route.fulfill({ json: categories });
    });

    await page.route("**/api/insights*", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith(".xml")) {
        await route.continue();
        return;
      }
      const categorySlug = url.searchParams.get("categorySlug") ?? "";
      const pageNum = Math.max(1, parseInt(url.searchParams.get("page") ?? "1", 10) || 1);
      const pageSize = Math.max(1, parseInt(url.searchParams.get("pageSize") ?? "12", 10) || 12);

      const filtered = categorySlug
        ? posts.filter((p) => p.categories.some((c) => c.slug === categorySlug))
        : posts;
      const slice = filtered.slice((pageNum - 1) * pageSize, pageNum * pageSize);
      await route.fulfill({
        json: { items: slice, total: filtered.length, page: pageNum, pageSize },
      });
    });

    await page.goto("/insights", { waitUntil: "networkidle" });
    await expect(
      page.getByRole("heading", { name: "AI Operating Model Part 1", exact: true }),
    ).toBeVisible();
    await page.evaluate(() => {
      document.documentElement.dataset.sameDoc = "insights";
    });

    const allPill = page.getByRole("button", { name: "All", exact: true });
    const leadershipPill = page.getByRole("button", { name: "Leadership", exact: true });
    await expect(allPill).toHaveAttribute("aria-pressed", "true");
    await expect(leadershipPill).toHaveAttribute("aria-pressed", "false");

    await activateWithKeyboard(leadershipPill, "Enter");
    await expect(page).toHaveURL(/category=leadership/);
    await expect(leadershipPill).toHaveAttribute("aria-pressed", "true");
    await expect(allPill).toHaveAttribute("aria-pressed", "false");
    await expect(
      page.getByRole("heading", { name: "Executive Leadership Brief 14", exact: true }),
    ).toBeVisible();

    // Browser back / forward restores category filter and pressed state.
    await page.goBack();
    await expect(page).toHaveURL(/\/insights$/);
    await expect(allPill).toHaveAttribute("aria-pressed", "true");
    await expect(
      page.getByRole("heading", { name: "AI Operating Model Part 1", exact: true }),
    ).toBeVisible();

    await page.goForward();
    await expect(page).toHaveURL(/category=leadership/);
    await expect(leadershipPill).toHaveAttribute("aria-pressed", "true");

    await activateWithKeyboard(allPill, "Space");
    await expect(page).toHaveURL(/\/insights$/);
    await expect(allPill).toHaveAttribute("aria-pressed", "true");

    // Search filters visible posts, syncs ?q= to URL, and supports back/forward.
    const searchInput = page.getByRole("searchbox", { name: "Search posts" });
    await searchInput.fill("Part 5");
    await searchInput.press("Enter");
    await expect(page).toHaveURL(/q=Part\+5|q=Part%205/);
    await expect(
      page.getByRole("heading", { name: "AI Operating Model Part 5", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "AI Operating Model Part 1", exact: true }),
    ).toHaveCount(0);

    await page.goBack();
    await expect(page).toHaveURL(/\/insights$/);
    await expect(searchInput).toHaveValue("");
    await expect(
      page.getByRole("heading", { name: "AI Operating Model Part 1", exact: true }),
    ).toBeVisible();

    await page.goForward();
    await expect(page).toHaveURL(/q=Part\+5|q=Part%205/);
    await expect(searchInput).toHaveValue("Part 5");
    await expect(
      page.getByRole("heading", { name: "AI Operating Model Part 5", exact: true }),
    ).toBeVisible();

    // Clear search -> pagination returns, updates ?page=2, and supports back/forward.
    await searchInput.fill("");
    await searchInput.press("Enter");
    await expect(page).toHaveURL(/\/insights$/);
    const nextBtn = page.getByRole("button", { name: "Next", exact: true });
    await expect(nextBtn).toBeVisible();
    await activateWithKeyboard(nextBtn, "Enter");
    await expect(page).toHaveURL(/page=2/);
    await expect(page.getByText("Page 2 of 2")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Executive Leadership Brief 14", exact: true }),
    ).toBeVisible();

    await page.goBack();
    await expect(page).toHaveURL(/\/insights$/);
    await expect(page.getByText("Page 1 of 2")).toBeVisible();

    await page.goForward();
    await expect(page).toHaveURL(/page=2/);
    await expect(page.getByText("Page 2 of 2")).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-same-doc", "insights");

    // Direct navigation to a shared filtered URL restores category and search.
    await page.goto("/insights?category=leadership&q=Brief", {
      waitUntil: "domcontentloaded",
    });
    await expect(leadershipPill).toHaveAttribute("aria-pressed", "true");
    await expect(searchInput).toHaveValue("Brief");
    await expect(
      page.getByRole("heading", { name: "Executive Leadership Brief 14", exact: true }),
    ).toBeVisible();
  });

  test("/search: kind tabs with aria-pressed and keyboard-reachable Load more button", async ({
    page,
  }) => {
    const page1Items = Array.from({ length: 10 }, (_, i) => ({
      id: `s-${i + 1}`,
      kind: i % 2 === 0 ? "post" : "case_study",
      slug: `result-${i + 1}`,
      title: `Search Result ${i + 1}`,
      url: `/insights/result-${i + 1}`,
      excerptHtml: `Matched <mark>transformation</mark> snippet ${i + 1}.`,
    }));
    const page2Items = [
      {
        id: "s-11",
        kind: "post",
        slug: "result-11",
        title: "Search Result 11 (Page 2)",
        url: "/insights/result-11",
        excerptHtml: "Second page <mark>transformation</mark> snippet.",
      },
    ];

    let releasePage2: (() => void) | null = null;
    const page2Gate = new Promise<void>((resolve) => {
      releasePage2 = resolve;
    });

    await page.route("**/api/search?*", async (route) => {
      const params = new URL(route.request().url()).searchParams;
      const q = params.get("q") ?? "";
      const kind = params.get("kind") ?? "all";
      const cursor = params.get("cursor");

      if (q === "nomatch") {
        await route.fulfill({ json: { items: [], nextCursor: null, searchId: "empty-1" } });
        return;
      }

      if (cursor === "cursor-2") {
        await page2Gate;
        await route.fulfill({
          json: { items: page2Items, nextCursor: null, searchId: "srch-1" },
        });
        return;
      }

      const filtered = kind === "all" ? page1Items : page1Items.filter((item) => item.kind === kind);
      await route.fulfill({
        json: {
          items: filtered,
          nextCursor: kind === "all" ? "cursor-2" : null,
          searchId: "srch-1",
        },
      });
    });

    await page.goto("/search?q=transformation", { waitUntil: "networkidle" });
    await expect(page.getByTestId("search-result-0")).toBeVisible();

    const allTab = page.getByTestId("search-tab-all");
    const insightsTab = page.getByTestId("search-tab-insights");
    await expect(allTab).toHaveAttribute("aria-pressed", "true");
    await expect(insightsTab).toHaveAttribute("aria-pressed", "false");

    // Keyboard activation of kind tab updates URL (?kind=post) and aria-pressed.
    await activateWithKeyboard(insightsTab, "Enter");
    await expect(page).toHaveURL(/kind=post/);
    await expect(insightsTab).toHaveAttribute("aria-pressed", "true");
    await expect(allTab).toHaveAttribute("aria-pressed", "false");

    // Return to All so Load more button is present.
    await activateWithKeyboard(allTab, "Enter");
    await expect(allTab).toHaveAttribute("aria-pressed", "true");

    const loadMoreBtn = page.getByTestId("search-load-more-button");
    await expect(loadMoreBtn).toBeVisible();
    await expect(loadMoreBtn).toHaveAttribute("type", "button");

    // Verify Load more button is natively focusable and keyboard-activatable.
    await loadMoreBtn.focus();
    await expect(loadMoreBtn).toBeFocused();
    await page.keyboard.press("Enter");
    releasePage2?.();
    await expect(page.getByText("Search Result 11 (Page 2)")).toBeVisible();
    await expect(loadMoreBtn).toHaveCount(0);

    // Verify empty state Clear search button is keyboard-reachable.
    const input = page.getByTestId("search-input");
    await input.fill("nomatch");
    await input.press("Enter");
    await expect(page.getByTestId("search-empty")).toBeVisible();
    await activateWithKeyboard(page.getByRole("button", { name: "Clear search", exact: true }), "Enter");
    await expect(page).toHaveURL(/\/search$/);
  });

  test("/events: past-events accordion keyboard toggle and aria-expanded semantics", async ({
    page,
  }) => {
    const now = Date.now();
    const upcomingDate = new Date(now + 14 * 24 * 60 * 60 * 1000).toISOString();
    const pastDate = new Date(now - 30 * 24 * 60 * 60 * 1000).toISOString();

    await page.route("**/api/events", async (route) => {
      await route.fulfill({
        json: [
          {
            id: 101,
            slug: "future-summit",
            title: "Future AI Summit",
            startDate: upcomingDate,
            timezone: "America/New_York",
            location: "Virtual",
            imageUrl: null,
            registrationStatus: "OPEN",
            registrationUrl: "https://example.com/register",
            status: "PUBLISHED",
          },
          {
            id: 102,
            slug: "past-forum",
            title: "Past Transformation Forum",
            startDate: pastDate,
            timezone: "America/New_York",
            location: "Seattle, WA",
            imageUrl: null,
            registrationStatus: "CLOSED",
            registrationUrl: null,
            status: "ENDED",
          },
        ],
      });
    });

    await page.goto("/events", { waitUntil: "networkidle" });
    await expect(page.getByTestId("event-title-101")).toBeVisible();

    const pastSection = page.getByTestId("events-past-section");
    const accordionBtn = pastSection.locator("button[aria-expanded]");
    await expect(accordionBtn).toBeVisible();
    await expect(accordionBtn).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByTestId("event-title-102")).toHaveCount(0);

    // Expand via Enter.
    await activateWithKeyboard(accordionBtn, "Enter");
    await expect(accordionBtn).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByTestId("event-title-102")).toBeVisible();

    // Collapse via Space.
    await activateWithKeyboard(accordionBtn, "Space");
    await expect(accordionBtn).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByTestId("event-title-102")).toHaveCount(0);
  });

  test("/items: query-string topic/search filters, history, keyboard reset, and pagination", async ({
    page,
  }) => {
    const items = Array.from({ length: 11 }, (_, idx) => {
      const n = idx + 1;
      const isCopilot = n % 2 === 0;
      return {
        id: `item-${n}`,
        slug: `wp-collateral-${n}`,
        type: "white_paper",
        title: isCopilot ? `Copilot Adoption Playbook ${n}` : `Enterprise Governance Brief ${n}`,
        description: `Deterministic white paper item ${n}.`,
        heroImage: "",
        pillar: isCopilot ? "technology" : "strategic",
        tags: [isCopilot ? "copilot" : "governance"],
        url: `/items/wp-collateral-${n}`,
        publishedAt: "2026-03-01",
        featured: false,
      };
    });

    await page.route("**/api/collateral*", async (route) => {
      const params = new URL(route.request().url()).searchParams;
      expect(params.get("type")).toBe("white_paper");
      const topic = (params.get("topic") ?? "").trim().toLowerCase();
      const q = (params.get("q") ?? "").trim().toLowerCase();
      const pageNum = Math.max(1, parseInt(params.get("page") ?? "1", 10) || 1);
      const pageSize = Math.max(1, parseInt(params.get("pageSize") ?? "9", 10) || 9);

      const filtered = items.filter(
        (item) =>
          (!topic || item.tags.some((t) => t.toLowerCase().includes(topic))) &&
          (!q || item.title.toLowerCase().includes(q)),
      );
      const slice = filtered.slice((pageNum - 1) * pageSize, pageNum * pageSize);
      await route.fulfill({
        json: { items: slice, total: filtered.length, page: pageNum, pageSize },
      });
    });

    await page.goto("/items", { waitUntil: "networkidle" });
    await expect(
      page.getByRole("heading", { name: "Enterprise Governance Brief 1", exact: true }),
    ).toBeVisible();
    await page.evaluate(() => {
      document.documentElement.dataset.sameDoc = "items";
    });

    // Topic filter updates ?topic= and refetches matching white papers.
    const topicInput = page.locator("#items-topic");
    await topicInput.fill("copilot");
    await expect(page).toHaveURL(/topic=copilot/);
    await expect(
      page.getByRole("heading", { name: "Copilot Adoption Playbook 2", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Enterprise Governance Brief 1", exact: true }),
    ).toHaveCount(0);

    // History back / forward preserves same document and query-string state.
    await page.goBack();
    await expect(page).toHaveURL(/\/items$/);
    await expect(
      page.getByRole("heading", { name: "Enterprise Governance Brief 1", exact: true }),
    ).toBeVisible();

    await page.goForward();
    await expect(page).toHaveURL(/topic=copilot/);
    await expect(
      page.getByRole("heading", { name: "Copilot Adoption Playbook 2", exact: true }),
    ).toBeVisible();

    // Combining topic with an unmatched search shows empty state + keyboard reset.
    const searchInput = page.locator("#items-search");
    await searchInput.fill("nonexistent-brief");
    await searchInput.press("Enter");
    await expect(page).toHaveURL(/topic=copilot/);
    await expect(page).toHaveURL(/q=nonexistent-brief/);

    const emptyReset = page.getByTestId("filter-items-reset-empty");
    await expect(emptyReset).toBeVisible();
    await activateWithKeyboard(emptyReset, "Enter");
    await expect(page).toHaveURL(/\/items$/);
    await expect(
      page.getByRole("heading", { name: "Enterprise Governance Brief 1", exact: true }),
    ).toBeVisible();

    // Search + toolbar Clear button via keyboard.
    await searchInput.fill("Playbook 10");
    await searchInput.press("Enter");
    await expect(page).toHaveURL(/q=Playbook\+10|q=Playbook%2010/);
    await expect(
      page.getByRole("heading", { name: "Copilot Adoption Playbook 10", exact: true }),
    ).toBeVisible();
    await activateWithKeyboard(page.getByTestId("filter-items-clear"), "Space");
    await expect(page).toHaveURL(/\/items$/);

    // Keyboard pagination updates ?page=2 and returns to page 1.
    await activateWithKeyboard(page.getByRole("button", { name: "Next", exact: true }), "Enter");
    await expect(page).toHaveURL(/page=2/);
    await expect(page.getByText("Page 2 of 2")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Copilot Adoption Playbook 10", exact: true }),
    ).toBeVisible();

    await activateWithKeyboard(page.getByRole("button", { name: "Previous", exact: true }), "Enter");
    await expect(page).toHaveURL(/\/items$/);
    await expect(page.getByText("Page 1 of 2")).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-same-doc", "items");
  });

  test("/polaris: episode list rendering and keyboard-accessible playback, links, and subscription controls", async ({
    page,
  }) => {
    const silentWav =
      "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";
    const episodes = [
      {
        id: "ep-1",
        slug: "ai-operating-model",
        title: "Designing an AI Operating Model",
        episodeNumber: 42,
        summary:
          "Polaris is a production of Synozur \u2013 the transformation company. Practical lessons from enterprise rollouts.",
        guestName: "Jordan Lee",
        audioUrl: silentWav,
        appleUrl: "https://podcasts.apple.com/example-42",
        spotifyUrl: "https://open.spotify.com/example-42",
        durationSeconds: 1860,
        artworkUrl: "/images/polaris/show.jpg",
        publishedAt: "2026-03-15T00:00:00Z",
        featured: true,
        featuredRank: 1,
      },
      {
        id: "ep-2",
        slug: "north-star-governance",
        title: "North Star Governance at Scale",
        episodeNumber: 41,
        summary: "How leadership teams align AI investments with measurable outcomes.",
        guestName: "Morgan Patel",
        audioUrl: silentWav,
        appleUrl: null,
        spotifyUrl: null,
        durationSeconds: 1500,
        artworkUrl: "/images/polaris/show.jpg",
        publishedAt: "2026-02-20T00:00:00Z",
        featured: false,
        featuredRank: null,
      },
    ];

    await page.route("**/api/polaris/episodes*", async (route) => {
      await route.fulfill({ json: { items: episodes } });
    });

    await page.goto("/polaris", { waitUntil: "networkidle" });
    await expect(
      page.getByRole("heading", { name: "Polaris Pathways Podcast", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Designing an AI Operating Model", exact: true }),
    ).toBeVisible();
    await expect(page.getByText("North Star Governance at Scale")).toBeVisible();

    // Subscription links are keyboard-focusable.
    const appleLink = page.getByRole("link", { name: "Apple Podcasts", exact: true });
    await appleLink.focus();
    await expect(appleLink).toBeFocused();

    // Featured episode play/pause button toggles aria-label via Enter and Space without navigating.
    const featuredPlayBtn = page
      .getByRole("button", { name: "Play Designing an AI Operating Model", exact: true })
      .first();
    await activateWithKeyboard(featuredPlayBtn, "Enter");
    const featuredPauseBtn = page
      .getByRole("button", { name: "Pause Designing an AI Operating Model", exact: true })
      .first();
    await expect(featuredPauseBtn).toBeVisible();
    await expect(page).toHaveURL(/\/polaris$/);

    await activateWithKeyboard(featuredPauseBtn, "Space");
    await expect(featuredPlayBtn).toBeVisible();

    // Compact list play button toggles playback via keyboard without following parent episode link.
    const listPlayBtn = page.getByRole("button", {
      name: "Play North Star Governance at Scale",
      exact: true,
    });
    await activateWithKeyboard(listPlayBtn, "Enter");
    await expect(
      page.getByRole("button", { name: "Pause North Star Governance at Scale", exact: true }),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/polaris$/);

    // Subscription form validation, error handling, keyboard submission, and confirmation feedback.
    const subscribeRequests: Array<Record<string, unknown>> = [];
    let failFirstSubscribe = true;
    await page.route("**/api/forms/subscribe", async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      const body = route.request().postDataJSON() as Record<string, unknown>;
      subscribeRequests.push(body);
      if (failFirstSubscribe) {
        failFirstSubscribe = false;
        await route.fulfill({
          status: 500,
          json: { error: "Temporary subscription error." },
        });
        return;
      }
      await route.fulfill({
        status: 200,
        json: { ok: true, id: 901 },
      });
    });

    const firstNameInput = page.locator("#polaris-firstName");
    const lastNameInput = page.locator("#polaris-lastName");
    const emailInput = page.locator("#polaris-email");
    const subscribeBtn = page.getByRole("main").getByRole("button", { name: "Subscribe" });

    // Empty / invalid email shows inline validation error without calling the API.
    await activateWithKeyboard(subscribeBtn, "Enter");
    const errorAlert = page.getByTestId("polaris-subscribe-error");
    await expect(errorAlert).toBeVisible();
    await expect(errorAlert).toContainText("valid email");
    expect(subscribeRequests).toHaveLength(0);

    // Fill fields and submit via keyboard; server error surfaces an alert.
    await firstNameInput.focus();
    await expect(firstNameInput).toBeFocused();
    await firstNameInput.fill("Jordan");
    await lastNameInput.focus();
    await expect(lastNameInput).toBeFocused();
    await lastNameInput.fill("Lee");
    await emailInput.focus();
    await expect(emailInput).toBeFocused();
    await emailInput.fill("jordan.lee@example.com");
    await expect(errorAlert).toHaveCount(0);

    await activateWithKeyboard(subscribeBtn, "Enter");
    await expect(errorAlert).toBeVisible();
    await expect(errorAlert).toContainText("Temporary subscription error.");
    expect(subscribeRequests).toHaveLength(1);
    expect(subscribeRequests[0]).toMatchObject({
      firstName: "Jordan",
      lastName: "Lee",
      email: "jordan.lee@example.com",
      source: "polaris",
    });

    // Retry via keyboard Enter inside the email input and verify confirmation feedback.
    await emailInput.focus();
    await page.keyboard.press("Enter");
    const confirmation = page.getByTestId("polaris-subscribe-success");
    await expect(confirmation).toBeVisible();
    await expect(confirmation).toHaveAttribute("role", "status");
    await expect(confirmation).toContainText("jordan.lee@example.com");
    expect(subscribeRequests).toHaveLength(2);
    expect(subscribeRequests[1]).toMatchObject({
      firstName: "Jordan",
      lastName: "Lee",
      email: "jordan.lee@example.com",
      source: "polaris",
    });
  });

  test("/workshops: category filter pills, aria-pressed, keyboard reset, and card links", async ({
    page,
  }) => {
    const workshops = [
      {
        id: "ws-1",
        slug: "ai-strategy-intensive",
        title: "AI Strategy Intensive",
        category: "AI Strategy",
        featured: true,
        shortDescription: "Align executives on high-ROI AI initiatives.",
        heroHeadline: "AI Strategy Intensive",
        heroSubhead: "Half-day leadership workshop.",
        heroImage: "/images/polaris/show.jpg",
        heroTrustBullets: [],
        primaryCTA: { label: "Request Workshop", href: "/start" },
        secondaryCTA: null,
        deliveryFormat: "Virtual or On-site",
        duration: "Half day",
        whoItsFor: [],
        idealParticipants: [],
        prerequisites: [],
        pain: { header: "", lead: "", tiles: [] },
        scope: { header: "", summary: "", bullets: [], included: [] },
        process: { header: "", steps: [] },
        deliverables: { header: "", core: [], executive: [], enablement: [], addOns: [] },
        price: { label: "Starting at", startingAt: 5000, display: "$5,000", timeline: "", whatIsIncluded: [] },
        diagnostic: null,
        competitiveIntel: null,
        toolingNote: null,
        outcomes: { header: "", bullets: [] },
        beforeExample: "",
        afterExample: "",
        sampleDeliverables: { header: "", link: null, thumbs: [] },
        faq: { header: "", items: [] },
        seo: { title: "AI Strategy Intensive", description: "" },
        displayOrder: 1,
        serviceId: null,
        solutionId: null,
        bookingId: null,
        sourceId: null,
        active: true,
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
      },
      {
        id: "ws-2",
        slug: "copilot-enablement-lab",
        title: "Copilot Enablement Lab",
        category: "AI Strategy",
        featured: false,
        shortDescription: "Hands-on Copilot adoption workshop.",
        heroHeadline: "Copilot Enablement Lab",
        heroSubhead: "Full-day practitioner workshop.",
        heroImage: "/images/polaris/show.jpg",
        heroTrustBullets: [],
        primaryCTA: { label: "Request Workshop", href: "/start" },
        secondaryCTA: null,
        deliveryFormat: "Virtual",
        duration: "1 day",
        whoItsFor: [],
        idealParticipants: [],
        prerequisites: [],
        pain: { header: "", lead: "", tiles: [] },
        scope: { header: "", summary: "", bullets: [], included: [] },
        process: { header: "", steps: [] },
        deliverables: { header: "", core: [], executive: [], enablement: [], addOns: [] },
        price: { label: "Starting at", startingAt: 7500, display: "$7,500", timeline: "", whatIsIncluded: [] },
        diagnostic: null,
        competitiveIntel: null,
        toolingNote: null,
        outcomes: { header: "", bullets: [] },
        beforeExample: "",
        afterExample: "",
        sampleDeliverables: { header: "", link: null, thumbs: [] },
        faq: { header: "", items: [] },
        seo: { title: "Copilot Enablement Lab", description: "" },
        displayOrder: 2,
        serviceId: null,
        solutionId: null,
        bookingId: null,
        sourceId: null,
        active: true,
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
      },
      {
        id: "ws-3",
        slug: "cloud-readiness-sprint",
        title: "Cloud Readiness Sprint",
        category: "Cloud Modernization",
        featured: false,
        shortDescription: "Assess architecture and migration sequencing.",
        heroHeadline: "Cloud Readiness Sprint",
        heroSubhead: "Two-day architecture workshop.",
        heroImage: "/images/polaris/show.jpg",
        heroTrustBullets: [],
        primaryCTA: { label: "Request Workshop", href: "/start" },
        secondaryCTA: null,
        deliveryFormat: "On-site",
        duration: "2 days",
        whoItsFor: [],
        idealParticipants: [],
        prerequisites: [],
        pain: { header: "", lead: "", tiles: [] },
        scope: { header: "", summary: "", bullets: [], included: [] },
        process: { header: "", steps: [] },
        deliverables: { header: "", core: [], executive: [], enablement: [], addOns: [] },
        price: { label: "Starting at", startingAt: 10000, display: "$10,000", timeline: "", whatIsIncluded: [] },
        diagnostic: null,
        competitiveIntel: null,
        toolingNote: null,
        outcomes: { header: "", bullets: [] },
        beforeExample: "",
        afterExample: "",
        sampleDeliverables: { header: "", link: null, thumbs: [] },
        faq: { header: "", items: [] },
        seo: { title: "Cloud Readiness Sprint", description: "" },
        displayOrder: 3,
        serviceId: null,
        solutionId: null,
        bookingId: null,
        sourceId: null,
        active: true,
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
      },
    ];

    await page.route("**/api/workshops*", async (route) => {
      await route.fulfill({ json: { items: workshops } });
    });

    await page.goto("/workshops", { waitUntil: "networkidle" });
    await expect(page.getByTestId("workshop-count")).toHaveText("Showing 3 of 3 workshops");

    const allPill = page.getByTestId("filter-category-all");
    const aiPill = page.getByTestId("filter-category-ai-strategy");
    const cloudPill = page.getByTestId("filter-category-cloud-modernization");

    await expect(allPill).toHaveAttribute("aria-pressed", "true");
    await expect(aiPill).toHaveAttribute("aria-pressed", "false");
    await expect(cloudPill).toHaveAttribute("aria-pressed", "false");

    // Keyboard filter via Enter updates aria-pressed, count, and visible cards.
    await activateWithKeyboard(cloudPill, "Enter");
    await expect(cloudPill).toHaveAttribute("aria-pressed", "true");
    await expect(allPill).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByTestId("workshop-count")).toHaveText("Showing 1 of 3 workshops");
    await expect(
      page.getByRole("heading", { name: "Cloud Readiness Sprint", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "AI Strategy Intensive", exact: true }),
    ).toHaveCount(0);

    // Switch category via Space.
    await activateWithKeyboard(aiPill, "Space");
    await expect(aiPill).toHaveAttribute("aria-pressed", "true");
    await expect(cloudPill).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByTestId("workshop-count")).toHaveText("Showing 2 of 3 workshops");
    await expect(
      page.getByRole("heading", { name: "AI Strategy Intensive", exact: true }),
    ).toBeVisible();

    // Keyboard reset restores all workshops and hides the Reset filter button.
    const resetBtn = page.getByTestId("filter-reset");
    await expect(resetBtn).toBeVisible();
    await activateWithKeyboard(resetBtn, "Enter");
    await expect(allPill).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("workshop-count")).toHaveText("Showing 3 of 3 workshops");
    await expect(resetBtn).toHaveCount(0);

    // Workshop card link is keyboard-focusable.
    const firstCardLink = page.locator('a[href="/workshops/ai-strategy-intensive"]');
    await firstCardLink.focus();
    await expect(firstCardLink).toBeFocused();
  });
});

test.describe("Resources zero horizontal overflow at 375px and 1280px (light & dark)", () => {
  const OVERFLOW_ROUTES = [
    "/library",
    "/white-papers",
    "/videos",
    "/webinars",
    "/case-studies",
    "/insights",
    "/search?q=ai",
    "/events",
    "/items",
    "/polaris",
    "/workshops",
  ] as const;

  const VIEWPORTS = [
    { name: "375px", width: 375, height: 812 },
    { name: "1280px", width: 1280, height: 800 },
  ] as const;

  for (const vp of VIEWPORTS) {
    for (const theme of ["light", "dark"] as const) {
      test(`zero horizontal overflow across Resources routes at ${vp.name} (${theme} mode)`, async ({
        page,
      }) => {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await setTheme(page, theme);

        for (const route of OVERFLOW_ROUTES) {
          await page.goto(route, { waitUntil: "networkidle" });
          await expect(page.locator("h1").first()).toBeVisible();

          const overflow = await page.evaluate(() => {
            const docEl = document.documentElement;
            const body = document.body;
            return {
              docScrollWidth: docEl.scrollWidth,
              docClientWidth: docEl.clientWidth,
              bodyScrollWidth: body.scrollWidth,
              innerWidth: window.innerWidth,
            };
          });

          expect(
            overflow.docScrollWidth,
            `${route} at ${vp.name} (${theme}): documentElement.scrollWidth (${overflow.docScrollWidth}) > clientWidth (${overflow.docClientWidth})`,
          ).toBeLessThanOrEqual(overflow.docClientWidth);
          expect(
            overflow.bodyScrollWidth,
            `${route} at ${vp.name} (${theme}): body.scrollWidth (${overflow.bodyScrollWidth}) > innerWidth (${overflow.innerWidth})`,
          ).toBeLessThanOrEqual(overflow.innerWidth);
        }
      });
    }
  }
});
