import type { Page } from "@playwright/test";
import { test, expect, legacy, promoted } from "./helpers/media-picker-fixture";

const picker = (page: Page) => page.getByRole("dialog", { name: "Media Library", exact: true });
const tiles = (page: Page) => picker(page).locator('[data-testid^="media-item-"]');
const oldTile = (page: Page) => page.getByTestId(`media-item-asset:${legacy.id}`);
const search = (page: Page) => page.getByTestId("input-media-search");

async function openPicker(page: Page) {
  await page.goto("/admin/people/events/new", { waitUntil: "domcontentloaded" });
  await page.getByTestId("button-pick-image").click();
  await expect(tiles(page)).toHaveCount(100);
}
async function category(page: Page, label: string) {
  await page.getByTestId("select-media-category").click();
  await page.getByRole("option", { name: label, exact: true }).click();
}

test("saved New York title selects an older asset as a real UUID with its exact URL and reopens once", async ({ page, library }) => {
  await openPicker(page);
  await expect(oldTile(page)).toHaveCount(0);
  await search(page).fill(legacy.altText!);
  await expect(oldTile(page)).toBeVisible();
  await expect(tiles(page)).toHaveCount(1);
  await expect(page.getByTestId(`media-caption-asset:${legacy.id}`)).toHaveText(legacy.altText!);
  expect(library.reads.some((params) => params.get("search") === legacy.altText)).toBe(true);
  expect(library.selections).toHaveLength(0);
  await oldTile(page).click();
  await expect(page.getByTestId("input-lightbox-title")).toHaveValue(legacy.altText!);
  await page.getByTestId("button-lightbox-select").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // This is the real event caller's preview, not the lightbox's resized URL.
  await expect(page.getByRole("img", { name: "Preview", exact: true })).toHaveAttribute("src", legacy.publicUrl!);
  expect(library.selections).toEqual(["/api/cms/library-assets/asset/30/media"]);

  await page.getByTestId("button-pick-image").click();
  await expect(search(page)).toHaveValue("");
  await search(page).fill(legacy.altText!);
  const current = page.getByTestId(`media-item-${promoted.id}`);
  await expect(current).toBeVisible();
  await expect(tiles(page)).toHaveCount(1);
  await expect(oldTile(page)).toHaveCount(0);
  // Re-selecting the canonical media row must not re-promote the legacy asset.
  await current.click();
  await page.getByTestId("button-lightbox-select").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(library.selections).toHaveLength(1);
  await expect(page.getByRole("img", { name: "Preview", exact: true })).toHaveAttribute("src", legacy.publicUrl!);

  // Observe the callback's UUID through the actual caller's save payload.
  await page.getByTestId("input-title").fill("Picker regression fixture");
  await page.getByTestId("input-slug").fill("picker-regression-fixture");
  await page.getByTestId("button-save").click();
  await expect.poll(() => library.saves.length).toBe(1);
  expect(library.saves[0].imageMediaId).toBe(promoted.id);
  expect(library.saves[0].imageMediaId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  expect(library.saves[0].imageAssetId).toBeNull();
});

test("visible category filters combine with title search and reset to all categories", async ({ page, library }) => {
  await openPicker(page);
  await category(page, "Locations");
  await expect(oldTile(page)).toBeVisible();
  await expect(tiles(page)).toHaveCount(1);
  await search(page).fill("New York");
  await expect.poll(() => library.reads.some((params) =>
    params.get("search") === "New York" && params.get("categoryId") === "locations" && params.get("page") === "1")).toBe(true);
  await category(page, "Studio");
  await expect(picker(page)).toContainText('No results for "New York"');
  await expect(tiles(page)).toHaveCount(0);
  await search(page).fill("");
  await expect(tiles(page)).toHaveCount(51);
  await category(page, "Uncategorized");
  await expect(tiles(page)).toHaveCount(50);
  expect(library.reads.at(-1)?.get("uncategorized")).toBe("true");
  expect(library.reads.at(-1)?.has("categoryId")).toBe(false);
  await category(page, "All categories");
  await expect(tiles(page)).toHaveCount(100);
  await expect(page.getByRole("button", { name: "Load more files", exact: true })).toBeVisible();
  expect(library.selections).toHaveLength(0);
  expect(library.saves).toHaveLength(0);
});

test("Load more appends older images without losing or duplicating the first page", async ({ page, library }) => {
  await openPicker(page);
  const firstPage = await tiles(page).evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-testid")));
  const more = page.getByRole("button", { name: "Load more files", exact: true });
  await more.click();
  await expect(tiles(page)).toHaveCount(102);
  await expect(oldTile(page)).toBeVisible();
  await expect(more).toHaveCount(0);
  const all = await tiles(page).evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-testid")));
  expect(all.slice(0, 100)).toEqual(firstPage);
  expect(new Set(all).size).toBe(102);
  expect(library.reads.some((params) => params.get("page") === "2" && params.get("pageSize") === "100" && params.get("kind") === "image")).toBe(true);
  // Changing filters after pagination starts over rather than appending stale rows.
  await category(page, "Locations");
  await expect(tiles(page)).toHaveCount(1);
  await expect(oldTile(page)).toBeVisible();
  expect(library.reads.at(-1)?.get("page")).toBe("1");
  expect(library.selections).toHaveLength(0);
  expect(library.saves).toHaveLength(0);
});
