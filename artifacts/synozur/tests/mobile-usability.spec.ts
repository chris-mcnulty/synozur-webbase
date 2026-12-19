import { expect, test, type Locator, type Page } from "@playwright/test";

const MOBILE_VIEWPORTS = [
  { name: "375x667", width: 375, height: 667 },
  { name: "390x844", width: 390, height: 844 },
  { name: "414x896", width: 414, height: 896 },
] as const;

const APP_SWITCHER_IDS = [
  "synozur",
  "galaxy",
  "vega",
  "constellation",
  "nebula",
  "orion",
  "zenith",
  "orbit",
] as const;

function composite(
  fg: { r: number; g: number; b: number; a: number },
  bg: { r: number; g: number; b: number },
): { r: number; g: number; b: number } {
  const a = Math.max(0, Math.min(1, fg.a));
  return {
    r: fg.r * a + bg.r * (1 - a),
    g: fg.g * a + bg.g * (1 - a),
    b: fg.b * a + bg.b * (1 - a),
  };
}

function relativeLuminance({ r, g, b }: { r: number; g: number; b: number }): number {
  const chan = [r, g, b].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * chan[0] + 0.7152 * chan[1] + 0.0722 * chan[2];
}

function contrastRatio(
  c1: { r: number; g: number; b: number },
  c2: { r: number; g: number; b: number },
): number {
  const l1 = relativeLuminance(c1);
  const l2 = relativeLuminance(c2);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Verify an element inside a scrollable container can be scrolled into view and hit-tested. */
async function expectReachableByScroll(
  page: Page,
  target: Locator,
  viewport: { width: number; height: number },
  label: string,
) {
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  expect(box, `${label} should have a bounding box`).not.toBeNull();
  expect(box!.y, `${label} top should be within viewport`).toBeGreaterThanOrEqual(-1);
  expect(
    box!.y + box!.height,
    `${label} bottom should be within viewport`,
  ).toBeLessThanOrEqual(viewport.height + 1);
  expect(box!.x, `${label} left should be within viewport`).toBeGreaterThanOrEqual(-1);
  expect(
    box!.x + box!.width,
    `${label} right should be within viewport`,
  ).toBeLessThanOrEqual(viewport.width + 1);

  const hit = await target.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const topEl = document.elementFromPoint(cx, cy);
    return !!topEl && (topEl === el || el.contains(topEl) || topEl.contains(el));
  });
  expect(hit, `${label} should be tappable at its center point`).toBe(true);
}

test.describe("Mobile usability regressions (MOB-01 to MOB-05)", () => {
  for (const vp of MOBILE_VIEWPORTS) {
    test.describe(`viewport ${vp.name}`, () => {
      test.use({ viewport: { width: vp.width, height: vp.height } });

      test("MOB-01: mobile navigation drawer scrolls cleanly in unscrolled and scrolled states and restores page scroll on close", async ({
        page,
      }) => {
        await page.goto("/", { waitUntil: "networkidle" });

        for (const mode of ["unscrolled", "scrolled"] as const) {
          if (mode === "scrolled") {
            await page.evaluate(() => window.scrollTo(0, 420));
            await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(200);
          } else {
            await page.evaluate(() => window.scrollTo(0, 0));
            await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
          }

          await page.getByRole("button", { name: "Open navigation" }).click();
          const drawer = page.locator("#mobile-nav-b");
          await expect(drawer).toBeVisible();

          // Expand Resources inside the drawer if not already expanded
          const resourcesToggle = drawer.getByRole("button", { name: "Resources" });
          if ((await resourcesToggle.getAttribute("aria-expanded")) !== "true") {
            await resourcesToggle.click();
          }

          // Confirm drawer itself stays within the viewport height
          const drawerBox = await drawer.boundingBox();
          expect(drawerBox, `drawer (${mode}) should have a bounding box`).not.toBeNull();
          expect(
            drawerBox!.y + drawerBox!.height,
            `drawer (${mode}) should not extend below the viewport`,
          ).toBeLessThanOrEqual(vp.height + 1);

          // Every link inside the expanded drawer, including Resources hub and Sign in,
          // must be reachable by scrolling and tappable without navigating away.
          const resourcesHubLink = drawer.getByRole("link", {
            name: /Visit the Resources hub/i,
          });
          await expectReachableByScroll(
            page,
            resourcesHubLink,
            vp,
            `Resources hub link (${mode})`,
          );

          const signInLink = drawer.getByRole("link", { name: "Sign in" });
          await expectReachableByScroll(page, signInLink, vp, `Sign in link (${mode})`);

          // Close the drawer and verify page scroll is restored
          await page.getByRole("button", { name: "Close navigation" }).click();
          await expect(drawer).toBeHidden();

          const bodyOverflow = await page.evaluate(() => document.body.style.overflow);
          expect(bodyOverflow).not.toBe("hidden");

          const targetY = mode === "scrolled" ? 100 : 350;
          await page.evaluate((y) => window.scrollTo(0, y), targetY);
          await expect
            .poll(() => page.evaluate(() => Math.round(window.scrollY)))
            .toBeGreaterThanOrEqual(targetY - 20);
        }
      });

      test("MOB-02: Synozur app switcher stays within viewport bounds and scrolls to all tiles and bottom link", async ({
        page,
      }) => {
        await page.goto("/", { waitUntil: "networkidle" });

        await page.getByTestId("button-synozur-app-switcher").click();
        const menu = page.locator("#synozur-app-menu");
        await expect(menu).toBeVisible();

        const menuBox = await menu.boundingBox();
        expect(menuBox).not.toBeNull();
        expect(menuBox!.x, "panel left inside viewport").toBeGreaterThanOrEqual(0);
        expect(
          menuBox!.x + menuBox!.width,
          "panel right inside viewport",
        ).toBeLessThanOrEqual(vp.width + 1);
        expect(menuBox!.y, "panel top inside viewport").toBeGreaterThanOrEqual(0);
        expect(
          menuBox!.y + menuBox!.height,
          "panel bottom inside viewport",
        ).toBeLessThanOrEqual(vp.height + 1);

        for (const appId of APP_SWITCHER_IDS) {
          const tile = menu.getByTestId(`app-switcher-item-${appId}`);
          await expectReachableByScroll(page, tile, vp, `app tile ${appId}`);
        }

        const bottomLink = menu.getByRole("link", { name: /Learn more at synozur\.com/i });
        await expectReachableByScroll(page, bottomLink, vp, "app switcher bottom link");

        await page.keyboard.press("Escape");
        await expect(menu).toBeHidden();
      });

      for (const theme of ["light", "dark"] as const) {
        test(`MOB-03: Ask Synozur menu button is visible and Back to Insights clears fixed header (${theme} theme)`, async ({
          page,
        }) => {
          await page.addInitScript((t) => {
            try {
              localStorage.setItem("synozur-theme", t);
            } catch {}
          }, theme);
          await page.emulateMedia({ colorScheme: theme });

          await page.goto("/insights/ask", { waitUntil: "networkidle" });

          const menuButton = page.getByRole("button", { name: "Open navigation" });
          await expect(menuButton).toBeVisible();

          // Measure contrast of the menu icon color against the rendered page background.
          // Resolve CSS Color 4 values (e.g. oklab/oklch) to sRGB via a 1x1 canvas.
          const colors = await page.evaluate(() => {
            const btn = document.querySelector<HTMLElement>(
              'button[aria-label="Open navigation"]',
            );
            const mainWrap = document.querySelector<HTMLElement>("main")?.parentElement;
            if (!btn || !mainWrap) return null;
            const toRgba = (cssColor: string) => {
              const canvas = document.createElement("canvas");
              canvas.width = 1;
              canvas.height = 1;
              const ctx = canvas.getContext("2d");
              if (!ctx) throw new Error("2d canvas unavailable");
              ctx.clearRect(0, 0, 1, 1);
              ctx.fillStyle = cssColor;
              ctx.fillRect(0, 0, 1, 1);
              const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
              return { r, g, b, a: a / 255 };
            };
            const fgCss = getComputedStyle(btn).color;
            const bgCss = getComputedStyle(mainWrap).backgroundColor;
            return {
              fgCss,
              bgCss,
              fg: toRgba(fgCss),
              bg: toRgba(bgCss),
            };
          });
          expect(colors).not.toBeNull();
          const fgRgb = composite(colors!.fg, colors!.bg);
          const ratio = contrastRatio(fgRgb, colors!.bg);
          expect(
            ratio,
            `Ask Synozur menu button contrast in ${theme} theme (${colors!.fgCss} on ${colors!.bgCss})`,
          ).toBeGreaterThanOrEqual(3.0);

          // Verify Back to Insights link clears the fixed header cleanly
          const clearance = await page.evaluate(() => {
            const header = document.querySelector("header")?.getBoundingClientRect();
            const backLink = document
              .querySelector('[data-testid="link-back-to-insights"]')
              ?.getBoundingClientRect();
            if (!header || !backLink) return null;
            return { headerBottom: header.bottom, backLinkTop: backLink.top };
          });
          expect(clearance).not.toBeNull();
          expect(
            clearance!.backLinkTop,
            "Back to Insights link should sit cleanly below the fixed header",
          ).toBeGreaterThanOrEqual(clearance!.headerBottom + 4);
        });
      }

      test("MOB-04: homepage hero logo retains natural aspect ratio without distortion", async ({
        page,
      }) => {
        await page.goto("/", { waitUntil: "networkidle" });

        const logo = page.locator('img[src*="sa-logo-horizontal-white.png"]');
        await expect(logo).toBeVisible();

        const metrics = await logo.evaluate((el: HTMLImageElement) => {
          const r = el.getBoundingClientRect();
          return {
            width: r.width,
            height: r.height,
            right: r.right,
            naturalWidth: el.naturalWidth,
            naturalHeight: el.naturalHeight,
          };
        });

        expect(metrics.naturalWidth).toBeGreaterThan(0);
        expect(metrics.naturalHeight).toBeGreaterThan(0);
        expect(metrics.width).toBeGreaterThan(0);
        expect(metrics.height).toBeGreaterThan(0);
        expect(metrics.right).toBeLessThanOrEqual(vp.width + 1);

        const renderedRatio = metrics.width / metrics.height;
        const naturalRatio = metrics.naturalWidth / metrics.naturalHeight;
        const distortion = Math.abs(renderedRatio - naturalRatio) / naturalRatio;
        expect(
          distortion,
          `aspect ratio distortion (${(distortion * 100).toFixed(2)}%) must be < 1%`,
        ).toBeLessThan(0.01);
      });

      test("MOB-05: Privacy Policy and Terms of Service headings clear the fixed header at scroll top", async ({
        page,
      }) => {
        for (const route of ["/privacy", "/terms"] as const) {
          await page.goto(route, { waitUntil: "networkidle" });
          await page.evaluate(() => window.scrollTo(0, 0));

          const clearance = await page.evaluate(() => {
            const header = document.querySelector("header")?.getBoundingClientRect();
            const h1 = document.querySelector("h1")?.getBoundingClientRect();
            if (!header || !h1) return null;
            return { headerBottom: header.bottom, h1Top: h1.top };
          });

          expect(clearance, `${route} should render header and h1`).not.toBeNull();
          expect(
            clearance!.h1Top,
            `${route} h1 should clear the fixed header at scroll top`,
          ).toBeGreaterThanOrEqual(clearance!.headerBottom + 8);
        }
      });
    });
  }

  test("MOB-04 desktop parity: homepage hero logo keeps existing desktop dimensions", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/", { waitUntil: "networkidle" });

    const logo = page.locator('img[src*="sa-logo-horizontal-white.png"]');
    await expect(logo).toBeVisible();

    const metrics = await logo.evaluate((el: HTMLImageElement) => {
      const r = el.getBoundingClientRect();
      return {
        width: r.width,
        height: r.height,
        naturalWidth: el.naturalWidth,
        naturalHeight: el.naturalHeight,
      };
    });

    // Baseline desktop dimensions at 1280x800: 477.94 x 136 (md:max-h-32 at 17px root rem).
    expect(Math.abs(metrics.height - 136)).toBeLessThanOrEqual(1);
    expect(Math.abs(metrics.width - 477.94)).toBeLessThanOrEqual(1.5);

    const renderedRatio = metrics.width / metrics.height;
    const naturalRatio = metrics.naturalWidth / metrics.naturalHeight;
    const distortion = Math.abs(renderedRatio - naturalRatio) / naturalRatio;
    expect(distortion).toBeLessThan(0.01);
  });
});
