import { test as base, expect, type Page } from "@playwright/test";
import type { LibraryAssetItem } from "@workspace/api-client-react";

// Owned, in-memory upload fixtures. No user uploads or filesystem allowlist
// changes are needed by the local Playwright runner.
export const pdfFile = {
  name: "replacement report.pdf",
  mimeType: "application/pdf",
  buffer: Buffer.from("%PDF-1.7\n1 0 obj<</Type/Catalog>>endobj\n%%EOF\n"),
};
export const imageFile = {
  name: "replacement.png",
  mimeType: "image/png",
  // 1 × 1 PNG; the isolated API fixture reports its new decoded dimensions.
  buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=", "base64"),
};

export const original: LibraryAssetItem = {
  source: "media", id: "replacement-fixture", storageKey: "/objects/uploads/original",
  publicUrl: "/api/storage/objects/uploads/original?source=library",
  originalName: "original.pdf", mime: "application/pdf", byteSize: 4096,
  altText: "Replacement regression report", tags: ["approved", "report"],
  categoryId: "reports", categoryLabel: "Reports",
  width: null, height: null, replacedAt: null, uploadedAt: "2026-01-01T00:00:00.000Z",
};

export type ReplacementWrite = { path: string; name: string; type: string; contentType: string; bytes: Buffer };

export async function replacementFixture(page: Page, item: LibraryAssetItem = original, roles = ["admin"]) {
  let stored = structuredClone(item);
  let listReads = 0;
  let failure: { status: number; body: string } | null = null;
  let release: (() => void) | undefined;
  let pending: Promise<void> | undefined;
  const writes: ReplacementWrite[] = [];
  const unexpected: string[] = [];
  const user = { id: "fixture-user", email: "fixture@example.test", displayName: "Fixture Admin", roles };
  const endpoint = `/api/cms/library-assets/${item.source}/${encodeURIComponent(item.id)}/file`;

  // All API traffic, including auth responses, is local to this test context.
  // This neither logs into nor weakens authentication on the running app.
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();
    if (method === "PUT" && path === endpoint) {
      const headers = request.headers();
      const bytes = request.postDataBuffer() ?? Buffer.alloc(0);
      const name = decodeURIComponent(headers["x-file-name"] ?? "");
      const type = headers["x-file-type"] ?? "";
      writes.push({ path, name, type, contentType: headers["content-type"], bytes });
      if (pending) await pending;
      if (failure) {
        await route.fulfill({ status: failure.status, contentType: "application/json", body: failure.body });
      } else {
        stored = {
          ...stored, originalName: name, mime: type, byteSize: bytes.length,
          width: type.startsWith("image/") ? 1 : null,
          height: type.startsWith("image/") ? 1 : null,
          replacedAt: "2026-12-03T12:00:00.000Z",
        };
        await route.fulfill({ json: stored });
      }
      return;
    }
    if (path.startsWith("/api/storage/") && method === "GET") {
      await route.fulfill({ contentType: "image/png", body: imageFile.buffer });
      return;
    }
    let json: unknown = { items: [] };
    if (method === "GET" && path === "/api/auth/session") json = { signedIn: true, user };
    else if (method === "GET" && path === "/api/auth/me") json = user;
    else if (method === "GET" && path === "/api/admin/me") json = { authorized: roles.includes("admin"), email: user.email };
    else if (method === "GET" && path === "/api/site-settings") json = {};
    else if (method === "GET" && path === `/api/cms/library-assets/${item.source}/${encodeURIComponent(item.id)}/usage`) {
      json = { items: [], total: 0, warnings: [] };
    }
    else if (method === "GET" && path === "/api/cms/library/assets") {
      listReads++;
      json = { items: [stored], total: 1 };
    } else if (method === "GET" && path === "/api/cms/asset-categories") {
      json = { items: [{ id: "reports", slug: "reports", label: "Reports", sortOrder: 0 }] };
    } else if (method !== "GET" && !["/api/traffic/collect", "/api/metrics/cwv", "/api/csp/report"].includes(path)) {
      unexpected.push(`${method} ${path}`);
      await route.abort("blockedbyclient");
      return;
    }
    await route.fulfill({ json });
  });
  return {
    writes,
    read: () => structuredClone(stored),
    listReads: () => listReads,
    fail: (status: number, body: string) => { failure = { status, body }; },
    recover: () => { failure = null; },
    pause: () => { pending = new Promise<void>((resolve) => { release = resolve; }); },
    resume: () => { release?.(); pending = undefined; },
    assertSafe: () => expect(unexpected, "no unexpected API writes").toEqual([]),
  };
}

// Check safety even when a behavioral assertion fails, and release stalled
// requests before the browser context closes.
export const test = base.extend<{ replacement: Awaited<ReturnType<typeof replacementFixture>> }>({
  replacement: async ({ page }, use) => {
    const fixture = await replacementFixture(page);
    try { await use(fixture); } finally { fixture.resume(); fixture.assertSafe(); }
  },
});
export { expect };
