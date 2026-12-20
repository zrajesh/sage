import { defineConfig, devices } from "@playwright/test";

const PORT = 3200;
// A second server with sign-in switched to the simulator and test mode, for the auth journey.
const AUTH_PORT = 3201;
const databaseUrl = process.env["TEST_DATABASE_URL"] ?? "postgres://sage@localhost:5432/sage_test";
const executablePath = process.env["PLAYWRIGHT_CHROMIUM_PATH"];
const launchOptions = executablePath ? { executablePath } : {};

export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/helpers/e2e-setup.ts",
  fullyParallel: true,
  retries: 0,
  reporter: [["list"]],
  // The service worker is blocked by default: once it controls a page, the requests it passes on no
  // longer reach `page.route`, so routed failures would race its activation. The installable spec
  // allows it again.
  use: { baseURL: `http://localhost:${PORT}`, trace: "off", serviceWorkers: "block" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], launchOptions } },
    // A phone profile that still runs on Chromium.
    { name: "mobile", use: { ...devices["Pixel 7"], launchOptions } },
  ],
  webServer: [
    {
      command: `pnpm exec next start -p ${PORT}`,
      url: `http://localhost:${PORT}/api/v1/health`,
      reuseExistingServer: !process.env["CI"],
      timeout: 60_000,
    },
    {
      command: `pnpm exec next start -p ${AUTH_PORT}`,
      url: `http://localhost:${AUTH_PORT}/api/v1/health`,
      reuseExistingServer: !process.env["CI"],
      timeout: 60_000,
      env: {
        NODE_ENV: "test",
        APP_URL: `http://localhost:${AUTH_PORT}`,
        DATABASE_URL: databaseUrl,
        AUTH_SECRET: "e2e-only-secret-e2e-only-secret-e2e-only",
        ALLOWED_GITHUB_ID: "1001",
        ENABLE_TEST_SIGN_IN: "true",
        GITHUB_WEBHOOK_SECRET: "e2e-only-webhook-secret",
      },
    },
  ],
});
