import { existsSync } from "node:fs";
import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// Prefer the workspace-provided browser; ordinary CI uses Playwright's install.
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ??
  (existsSync("/repl/tools/bin/chromium") ? "/repl/tools/bin/chromium" : undefined);

export default defineConfig({
  ...base,
  testMatch: "asset-replacement.spec.ts",
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  use: {
    ...base.use,
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:80",
    serviceWorkers: "block",
    video: "off",
    launchOptions: { executablePath },
  },
});
