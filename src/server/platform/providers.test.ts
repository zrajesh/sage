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

  it("fails fast when a provider is switched to real before its adapter exists", () => {
    const config = loadConfig({ TAVILY_API_KEY: "k" });
    expect(() => createProviders(config)).toThrow(ProviderNotConfiguredError);
  });
});
