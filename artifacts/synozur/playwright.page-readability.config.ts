import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

export default defineConfig({
  ...base,
  testMatch: "page-readability.spec.ts",
  workers: 1,
  // The landing page scans many fade-in sections; when every validation
  // check runs in parallel the box is loaded and 30s is not enough.
  timeout: 90_000,
  use: {
    ...base.use,
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:80",
    serviceWorkers: "block",
    video: "off",
  },
});
