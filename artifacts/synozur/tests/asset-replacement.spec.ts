import { open } from "node:fs/promises";
import type { FileChooser, Page } from "@playwright/test";
import {
  test, expect, original, pdfFile, imageFile, replacementFixture,
} from "./helpers/asset-replacement-fixture";

const libraryPath = "/admin/library/assets";
const confirmation = (page: Page) => page.getByRole("dialog", { name: "Replace this file everywhere?" });
const card = (page: Page, source = "media") => page.getByTestId(`asset-card-${source}-${original.id}`);
const replaceButton = (page: Page) => page.getByTestId("button-replace-asset-file");
const confirmButton = (page: Page) => page.getByTestId("button-confirm-replace-file");

async function openAsset(page: Page, source = "media") {
  await page.goto(libraryPath, { waitUntil: "domcontentloaded" });
  await expect(card(page, source)).toBeVisible();
  await card(page, source).locator(".cursor-pointer").click();
  await expect(replaceButton(page)).toBeVisible();
}

async function choose(page: Page, file: Parameters<FileChooser["setFiles"]>[0] = pdfFile) {
  const chooser = page.waitForEvent("filechooser");
  await replaceButton(page).click();
  await (await chooser).setFiles(file);
}

for (const source of ["media", "asset"] as const) {
  test(`${source} PDF: Cancel sends nothing and the same file can be selected again`, async ({ page }) => {
    const f = await replacementFixture(page, { ...original, source });
    try {
      await openAsset(page, source);
      const before = f.read();
      await choose(page);
      await expect(confirmation(page)).toContainText("original.pdf (4.0 KB)");
      await expect(confirmation(page)).toContainText(pdfFile.name);
      await confirmation(page).getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(confirmation(page)).toHaveCount(0);
      expect(f.writes).toHaveLength(0);
      expect(f.read()).toEqual(before);
      await expect(replaceButton(page)).toBeVisible();
      await choose(page);
      await expect(confirmation(page)).toBeVisible();
      expect(f.writes).toHaveLength(0);
    } finally { f.assertSafe(); }
  });

  test(`${source} PDF: confirm uploads once, refreshes metadata and survives reload`, async ({ page }) => {
    const f = await replacementFixture(page, { ...original, source });
    try {
      await openAsset(page, source);
      const reads = f.listReads();
      await choose(page);
      expect(f.writes).toHaveLength(0);
      await confirmButton(page).click();
      await expect(page.getByText("File replaced", { exact: true })).toBeVisible();
      await expect(page.getByText("The existing URL and all asset references have been preserved.", { exact: true })).toBeVisible();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect.poll(f.listReads).toBeGreaterThan(reads);
      expect(f.writes).toEqual([{
        path: `/api/cms/library-assets/${source}/${original.id}/file`,
        name: pdfFile.name, type: "application/pdf",
        contentType: "application/octet-stream", bytes: pdfFile.buffer,
      }]);
      expect(f.read()).toEqual({
        ...original, source, originalName: pdfFile.name, byteSize: pdfFile.buffer.length,
        replacedAt: "2026-12-03T12:00:00.000Z",
      });
      // Reopen without reloading: this fails if React Query invalidation is lost.
      await card(page, source).locator(".cursor-pointer").click();
      const detail = page.getByRole("dialog");
      await expect(detail).toContainText(`${pdfFile.buffer.length} B`);
      await expect(detail).toContainText("application/pdf");
      await expect(detail).toContainText("Reports");
      await expect(detail.locator("input[readonly]")).toHaveValue(`${new URL(page.url()).origin}${original.publicUrl}`);
      await choose(page);
      await expect(confirmation(page)).toContainText(`${pdfFile.name} (${pdfFile.buffer.length} B)`);
      await page.reload({ waitUntil: "domcontentloaded" });
      await card(page, source).locator(".cursor-pointer").click();
      await expect(page.getByRole("dialog")).toContainText(`${pdfFile.buffer.length} B`);
      await choose(page);
      await expect(confirmation(page)).toContainText(`${pdfFile.name} (${pdfFile.buffer.length} B)`);
      expect(f.writes).toHaveLength(1);
    } finally { f.assertSafe(); }
  });
}

test("PDF validation toasts reject empty, non-PDF and oversized files before confirmation", async ({ page, replacement: f }, testInfo) => {
  await openAsset(page);
  const before = f.read();
  const invalid = [
    { file: { ...pdfFile, buffer: Buffer.alloc(0) }, title: "Choose a non-empty file up to 50 MB" },
    { file: { name: "not-a-pdf.txt", mimeType: "text/plain", buffer: Buffer.from("not a PDF") }, title: "Choose another PDF" },
    { file: { ...pdfFile, mimeType: "text/html" }, title: "Choose another PDF" },
  ];
  for (const { file, title } of invalid) {
    await choose(page, file);
    await expect(page.getByText(title, { exact: true })).toBeVisible();
    await expect(confirmation(page)).toHaveCount(0);
    expect(f.writes).toHaveLength(0);
    expect(f.read()).toEqual(before);
  }
  // Playwright caps in-memory payloads at 50 MB. A disposable sparse file
  // exercises the actual browser File.size limit without allocating 50 MB.
  const oversizedPath = testInfo.outputPath("oversized.pdf");
  const oversized = await open(oversizedPath, "w");
  try { await oversized.truncate(50 * 1024 * 1024 + 1); } finally { await oversized.close(); }
  await choose(page, oversizedPath);
  await expect(page.getByText("Choose a non-empty file up to 50 MB", { exact: true })).toBeVisible();
  await expect(confirmation(page)).toHaveCount(0);
  expect(f.writes).toHaveLength(0);
  expect(f.read()).toEqual(before);
  await choose(page);
  await expect(confirmation(page)).toBeVisible();
});

for (const error of [
  { status: 400, body: JSON.stringify({ error: "Choose a valid PDF file." }), message: "Choose a valid PDF file." },
  { status: 413, body: "Payload too large", message: "File exceeds the 50 MB limit." },
  { status: 500, body: "Unavailable", message: "Replacement failed." },
]) {
  test(`HTTP ${error.status}: error toast preserves metadata and selected file for retry`, async ({ page, replacement: f }) => {
    await openAsset(page);
    const before = f.read();
    f.fail(error.status, error.body);
    await choose(page);
    await confirmButton(page).click();
    await expect(page.getByText("Could not replace file", { exact: true })).toBeVisible();
    await expect(page.getByText(error.message, { exact: true })).toBeVisible();
    await expect(confirmation(page)).toContainText(pdfFile.name);
    await expect(confirmButton(page)).toBeEnabled();
    await expect(page.getByText("File replaced", { exact: true })).toHaveCount(0);
    expect(f.read()).toEqual(before);
    expect(f.writes).toHaveLength(1);
    f.recover();
    await confirmButton(page).click();
    await expect(page.getByText("File replaced", { exact: true })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(f.writes).toHaveLength(2);
  });
}

test("pending upload cannot be confirmed twice, cancelled, or dismissed with Escape", async ({ page, replacement: f }) => {
  await openAsset(page);
  f.pause();
  await choose(page);
  await confirmButton(page).click();
  await expect.poll(() => f.writes.length).toBe(1);
  await expect(confirmButton(page)).toBeDisabled();
  await expect(confirmButton(page)).toHaveText("Replacing…");
  await expect(confirmation(page).getByRole("button", { name: "Cancel", exact: true })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(confirmation(page)).toBeVisible();
  expect(f.writes).toHaveLength(1);
  f.resume();
  await expect(page.getByText("File replaced", { exact: true })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("image metadata and cache-busted preview refresh without changing the download URL", async ({ page }) => {
  const image = { ...original, originalName: "original.png", mime: "image/png", width: 12, height: 8 };
  const f = await replacementFixture(page, image);
  try {
    await openAsset(page);
    await expect(page.getByRole("dialog")).toContainText("12 × 8px");
    await page.getByTestId("input-asset-lightbox-title").fill("Unsaved image title");
    await expect(replaceButton(page)).toBeDisabled();
    await expect(page.getByText("Save your title and tag edits before replacing the file.")).toBeVisible();
    await page.getByTestId("input-asset-lightbox-title").fill(original.altText!);
    await expect(replaceButton(page)).toBeEnabled();
    await choose(page, imageFile);
    await confirmButton(page).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(card(page).locator("img")).toHaveAttribute("src", /[?&]v=2026-12-03T12%3A00%3A00.000Z/);
    await card(page).locator(".cursor-pointer").click();
    const detail = page.getByRole("dialog");
    await expect(detail).toContainText("1 × 1px");
    await expect(detail).toContainText(`${imageFile.buffer.length} B`);
    await expect(detail.getByRole("img")).toHaveAttribute("src", /[?&]v=2026-12-03T12%3A00%3A00.000Z/);
    await expect(detail.locator("input[readonly]")).toHaveValue(`${new URL(page.url()).origin}${original.publicUrl}`);
    await expect(page.getByTestId("input-asset-lightbox-title")).toHaveValue(original.altText!);
    expect(f.read().tags).toEqual(original.tags);
    expect(f.read().categoryId).toBe(original.categoryId);
    expect(f.writes[0].bytes).toEqual(imageFile.buffer);
    expect(f.writes).toHaveLength(1);
  } finally { f.assertSafe(); }
});
