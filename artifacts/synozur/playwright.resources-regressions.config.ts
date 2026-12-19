import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

export default defineConfig({
  ...base,
  testMatch: "resources-regressions.spec.ts",
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  use: {
    ...base.use,
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:80",
    serviceWorkers: "block",
    video: "off",
  },
});
