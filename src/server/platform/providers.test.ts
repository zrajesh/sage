import { describe, expect, it } from "vitest";
import { loadConfig } from "./config/config";
import { ProviderNotConfiguredError } from "./errors";
import { createProviders } from "./providers";

describe("createProviders", () => {
  it("builds every provider as a simulator when no keys are configured", () => {
    const { model, search, email } = createProviders(loadConfig({}));
    expect(model.id).toBe("simulated");
    expect(search.id).toBe("simulated-search");
    expect(email.id).toBe("simulated-email");
  });

  it("refuses to serve simulated providers in production", () => {
    const config = loadConfig({
      NODE_ENV: "production",
      APP_URL: "https://sage.example.test",
      DATABASE_URL: "postgres://db.invalid/sage",
      AUTH_SECRET: "x".repeat(40),
      ENCRYPTION_KEY: "y".repeat(40),
      BACKUP_KEY: "w".repeat(40),
      ALLOWED_GITHUB_ID: "1",
      CRON_SECRET: "z".repeat(40),
    });
    expect(() => createProviders(config)).toThrow(ProviderNotConfiguredError);
  });

  it("fails fast when a provider is switched to real before its adapter exists", () => {
    const config = loadConfig({ TAVILY_API_KEY: "k" });
    expect(() => createProviders(config)).toThrow(ProviderNotConfiguredError);
  });
});
