import { defineConfig } from "@playwright/test";
import isolated from "./playwright.asset-replacement.config";

export default defineConfig({
  ...isolated,
  testMatch: "media-picker.spec.ts",
});
