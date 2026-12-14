import { defineConfig } from "@playwright/test";

/**
 * Visual comparison (design 06, section 5: layout at every width compared against the previous
 * approved images). The approved images are kept outside the repository (ADR-129): screenshots never
 * enter the public repo, and rendered text differs between machines, so a baseline is only valid on
 * the machine that approved it. `pnpm test:visual:approve` records them; `pnpm test:visual` compares.
 */
const PORT = 3201;
const databaseUrl = process.env["TEST_DATABASE_URL"] ?? "postgres://sage@localhost:5432/sage_test";
const baselineDir = process.env["VISUAL_BASELINE_DIR"] ?? ".visual-baseline";
const executablePath = process.env["PLAYWRIGHT_CHROMIUM_PATH"];

export default defineConfig({
  testDir: "tests/visual",
  globalSetup: "./tests/helpers/e2e-setup.ts",
  fullyParallel: true,
  retries: 0,
  reporter: [["list"]],
  snapshotPathTemplate: `${baselineDir}/{arg}{ext}`,
  expect: { toHaveScreenshot: { animations: "disabled", caret: "hide", maxDiffPixelRatio: 0.001 } },
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "off",
    launchOptions: executablePath ? { executablePath } : {},
  },
  projects: [
    { name: "seed", testMatch: /seed\.setup\.ts/ },
    { name: "visual", testMatch: /\.visual\.ts/, dependencies: ["seed"] },
  ],
  webServer: {
    command: `pnpm exec next start -p ${PORT}`,
    url: `http://localhost:${PORT}/api/v1/health`,
    reuseExistingServer: !process.env["CI"],
    timeout: 60_000,
    env: {
      NODE_ENV: "test",
      APP_URL: `http://localhost:${PORT}`,
      DATABASE_URL: databaseUrl,
      AUTH_SECRET: "e2e-only-secret-e2e-only-secret-e2e-only",
      ALLOWED_GITHUB_ID: "1001",
      ENABLE_TEST_SIGN_IN: "true",
      GITHUB_WEBHOOK_SECRET: "e2e-only-webhook-secret",
    },
  },
});
