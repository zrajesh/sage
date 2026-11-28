import { describe, expect, it } from "vitest";
import { createSimulatedGithub } from "./simulated-github";

const provider = createSimulatedGithub();

describe("simulated GitHub", () => {
  it("signs in a synthetic user from a matching code", async () => {
    expect(await provider.exchangeCode("code-sim-owner")).toEqual({
      id: "1001",
      login: "sim-owner",
    });
  });

  it("rejects an unknown code as a permanent failure", async () => {
    await expect(provider.exchangeCode("nope")).rejects.toMatchObject({ isRetryable: false });
  });

  it("lists synthetic issues", async () => {
    expect(await provider.listIssues("sim/repo")).toHaveLength(2);
  });
});
