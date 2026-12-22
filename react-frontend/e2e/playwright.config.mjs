import fs from "node:fs";
import { defineConfig } from "@playwright/test";

if (!process.env.E2E_WEB_URL) {
  throw new Error("Run the browser tests with: npm run test:e2e");
}

// Use the installed Chrome if there is one; otherwise Playwright's own Chromium.
const chrome = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/opt/google/chrome/chrome",
].some((file) => fs.existsSync(file));

export default defineConfig({
  testDir: ".",
  outputDir: "test-results",
  timeout: 45000,
  expect: { timeout: 10000 },
  workers: 2,
  fullyParallel: true,
  forbidOnly: true,
  reporter: "list",
  use: {
    baseURL: process.env.E2E_WEB_URL,
    channel: process.env.E2E_BROWSER_CHANNEL || (chrome ? "chrome" : undefined),
    viewport: { width: 1280, height: 800 },
    screenshot: "only-on-failure",
    trace: "off",
  },
});
