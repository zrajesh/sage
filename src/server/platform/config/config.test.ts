import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "./config";

const SECRET = "x".repeat(40);
const production = {
  NODE_ENV: "production",
  APP_URL: "https://sage.example.test",
  DATABASE_URL: "postgres://db.invalid/sage",
  AUTH_SECRET: SECRET,
  ENCRYPTION_KEY: SECRET,
  BACKUP_KEY: SECRET,
  ALLOWED_GITHUB_ID: "1",
  CRON_SECRET: SECRET,
};

describe("loadConfig", () => {
  it("defaults every provider to simulated when no keys are present", () => {
    const { providers } = loadConfig({});
    expect(Object.values(providers).every((mode) => mode === "simulated")).toBe(true);
  });

  it("treats blank values as absent", () => {
    expect(loadConfig({ GROQ_API_KEY: "  " }).providers.groq).toBe("simulated");
  });

  it("switches a provider to real when its key is present", () => {
    expect(loadConfig({ GROQ_API_KEY: "k" }).providers.groq).toBe("real");
  });

  it("keeps a provider that needs two variables simulated until both exist", () => {
    expect(loadConfig({ CLOUDFLARE_ACCOUNT_ID: "a" }).providers.cloudflare).toBe("simulated");
    const both = { CLOUDFLARE_ACCOUNT_ID: "a", CLOUDFLARE_AI_TOKEN: "t" };
    expect(loadConfig(both).providers.cloudflare).toBe("real");
  });

  it("rejects a malformed application URL and names the variable only", () => {
    const attempt = () => loadConfig({ APP_URL: "not a url" });
    expect(attempt).toThrow(ConfigError);
    expect(attempt).toThrow(/APP_URL/);
    expect(attempt).not.toThrow(/not a url/);
  });

  it("refuses to start in production without core secrets", () => {
    expect(() =>
      loadConfig({ NODE_ENV: "production", APP_URL: "https://sage.example.test" }),
    ).toThrow(/AUTH_SECRET/);
  });

  it("requires a backup key of full length in production (ADR-151)", () => {
    expect(() => loadConfig({ ...production, BACKUP_KEY: undefined })).toThrow(/BACKUP_KEY/);
    expect(() => loadConfig({ ...production, BACKUP_KEY: "short" })).toThrow(/shorter/);
    expect(loadConfig(production).backupKey).toBe(SECRET);
  });

  it("refuses short secrets in production", () => {
    expect(() => loadConfig({ ...production, AUTH_SECRET: "short" })).toThrow(/shorter/);
  });

  it("requires https for the application URL in production", () => {
    expect(() => loadConfig({ ...production, APP_URL: "http://sage.example.test" })).toThrow(
      /https/,
    );
  });

  it("accepts a complete production configuration", () => {
    expect(loadConfig(production).environment).toBe("production");
  });

  it("enables test sign-in only outside production", () => {
    expect(loadConfig({ ENABLE_TEST_SIGN_IN: "true" }).isTestSignInEnabled).toBe(true);
    expect(loadConfig({ ...production, ENABLE_TEST_SIGN_IN: "true" }).isTestSignInEnabled).toBe(
      false,
    );
  });

  it("allows the simulated sandbox only on a local machine outside production", () => {
    expect(loadConfig({}).isSimulatedSandboxAllowed).toBe(true);
    expect(loadConfig({ VERCEL: "1" }).isSimulatedSandboxAllowed).toBe(false);
    expect(loadConfig(production).isSimulatedSandboxAllowed).toBe(false);
  });
});

describe("cron secret", () => {
  it("is required and must be long in production", () => {
    expect(() => loadConfig({ ...production, CRON_SECRET: undefined })).toThrow(/CRON_SECRET/);
    expect(() => loadConfig({ ...production, CRON_SECRET: "short" })).toThrow(/shorter/);
    expect(loadConfig(production).cronSecret).toBe(SECRET);
  });
});
