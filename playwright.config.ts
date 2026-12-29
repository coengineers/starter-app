import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/e2e",
  globalSetup: "./tests/e2e/setup.ts",
  fullyParallel: false,
  workers: 1,
  // GitHub's machines are slow, so a first page load can take longer than five seconds there.
  expect: { timeout: process.env.CI ? 15000 : 5000 },
  retries: process.env.CI ? 1 : 0,
  use: { baseURL: "http://127.0.0.1:4310", trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    {
      name: "mobile",
      use: { ...devices["iPhone 13"], defaultBrowserType: "chromium" },
    },
  ],
  webServer: [
    {
      command: "pnpm dev:api",
      url: "http://127.0.0.1:8787/api/health",
      reuseExistingServer: !process.env.CI,
      timeout: 60000,
    },
    {
      command: "pnpm dev",
      url: "http://127.0.0.1:4310",
      reuseExistingServer: !process.env.CI,
      timeout: 60000,
    },
  ],
});
