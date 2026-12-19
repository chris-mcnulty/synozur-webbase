import { test as base, expect, type Page } from "@playwright/test";
import type { LibraryAssetItem, MediaItem } from "@workspace/api-client-react";

// Test-owned records and image bytes only. Nothing is uploaded or persisted.
export const legacy: LibraryAssetItem = {
  source: "asset", id: "30", storageKey: "/objects/uploads/picker-fixture-new-york.jpg",
  publicUrl: "/api/storage/objects/uploads/picker-fixture-new-york.jpg?source=library",
  altText: "New York City skyline at dusk", originalName: "AdobeStock_123456.jpeg",
  mime: "image/jpeg", categoryId: "locations", categoryLabel: "Locations",
  uploadedAt: "2020-01-01T00:00:00.000Z",
};
export const promoted: MediaItem = {
  id: "66400000-0000-4000-8000-000000000030",
  storageKey: legacy.storageKey, publicUrl: legacy.publicUrl,
  altText: legacy.altText, originalName: legacy.originalName, mime: legacy.mime,
  categoryId: legacy.categoryId, createdAt: legacy.uploadedAt,
};
const recent: LibraryAssetItem[] = Array.from({ length: 101 }, (_, index) => ({
  source: "media",
  id: `66400000-0000-4000-8000-${String(index + 100).padStart(12, "0")}`,
  storageKey: `/objects/uploads/picker-fixture-${index}.png`,
  altText: `Recent studio image ${index + 1}`, originalName: `studio-${index}.png`,
  mime: "image/png", uploadedAt: "2026-12-01T00:00:00.000Z",
  categoryId: index % 2 ? null : "studio",
}));
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=", "base64");

async function pickerFixture(page: Page) {
  let selected = false;
  const reads: URLSearchParams[] = [];
  const selections: string[] = [];
  const saves: Record<string, unknown>[] = [];
  const unexpected: string[] = [];
  const user = { id: "picker-fixture-user", email: "picker@example.test", displayName: "Fixture Admin", roles: ["admin"] };
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();
    if (method === "POST" && path === "/api/cms/library-assets/asset/30/media") {
      selections.push(path);
      selected = true;
      await route.fulfill({ json: promoted });
      return;
    }
    if (method === "POST" && path === "/api/admin/events") {
      saves.push(request.postDataJSON());
      await route.fulfill({ json: { id: 664, ...request.postDataJSON() } });
      return;
    }
    if (method === "GET" && path.startsWith("/api/storage/")) {
      await route.fulfill({ contentType: "image/png", body: png });
      return;
    }
    let json: unknown = { items: [] };
    if (method === "GET" && path === "/api/auth/session") json = { signedIn: true, user };
    else if (method === "GET" && path === "/api/auth/me") json = user;
    else if (method === "GET" && path === "/api/admin/me") json = { authorized: true, email: user.email };
    else if (method === "GET" && path === "/api/site-settings") json = {};
    else if (method === "GET" && ["/api/admin/team-members", "/api/admin/videos", "/api/admin/events"].includes(path)) json = [];
    else if (method === "GET" && path === "/api/cms/asset-categories") json = { items: [
      { id: "locations", slug: "location", label: "Locations", sortOrder: 0 },
      { id: "studio", slug: "studio", label: "Studio", sortOrder: 1 },
    ] };
    else if (method === "GET" && path === "/api/cms/library/assets") {
      reads.push(new URLSearchParams(url.search));
      // Promotion replaces the old record; it must not add a duplicate.
      const older: LibraryAssetItem = selected
        ? { ...legacy, ...promoted, source: "media" } : legacy;
      let items = [...recent, older];
      const search = url.searchParams.get("search")?.toLowerCase();
      if (search) items = items.filter((item) =>
        `${item.altText} ${item.originalName}`.toLowerCase().includes(search));
      if (url.searchParams.get("categoryId")) items = items.filter((item) =>
        item.categoryId === url.searchParams.get("categoryId"));
      if (url.searchParams.get("uncategorized") === "true") items = items.filter((item) => !item.categoryId);
      const pageSize = Number(url.searchParams.get("pageSize") ?? 100);
      const pageNumber = Number(url.searchParams.get("page") ?? 1);
      json = { items: items.slice((pageNumber - 1) * pageSize, pageNumber * pageSize), total: items.length };
    } else if (method !== "GET" && !["/api/traffic/collect", "/api/metrics/cwv", "/api/csp/report"].includes(path)) {
      unexpected.push(`${method} ${path}`);
      await route.abort("blockedbyclient");
      return;
    }
    await route.fulfill({ json });
  });
  return { reads, selections, saves, assertSafe: () => expect(unexpected, "no unexpected API writes").toEqual([]) };
}

export const test = base.extend<{ library: Awaited<ReturnType<typeof pickerFixture>> }>({
  library: [async ({ page }, use) => {
    const fixture = await pickerFixture(page);
    try { await use(fixture); } finally { fixture.assertSafe(); }
  }, { auto: true }],
});
export { expect };
