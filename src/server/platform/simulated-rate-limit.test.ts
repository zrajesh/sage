import { describe, expect, it } from "vitest";
import { createSimulatedCalendarApi } from "./calendar/simulated-calendar";
import { RateLimitError } from "./errors";
import { createSimulatedGithubApi } from "./github/simulated-github";
import { createSimulatedGmailApi } from "./gmail/simulated-gmail";
import { withSimulatedRateLimit } from "./simulated-rate-limit";

const GITHUB_TOKEN = "sim-github-access-test";
const GOOGLE_TOKEN = "sim-google-access-test";

describe("withSimulatedRateLimit", () => {
  it("refuses every GitHub call with the reset time while limited, then recovers", async () => {
    let remaining: number | undefined = 900;
    const api = withSimulatedRateLimit(createSimulatedGithubApi(), {
      limitedFor: () => remaining,
    });
    const listing = api.listRepositories(GITHUB_TOKEN);
    await expect(listing).rejects.toBeInstanceOf(RateLimitError);
    await expect(listing).rejects.toMatchObject({
      code: "rate_limited",
      isRetryable: true,
      retryAfterSeconds: 900,
    });
    remaining = undefined;
    const repositories = await api.listRepositories(GITHUB_TOKEN);
    expect(repositories.length).toBeGreaterThan(0);
    expect(api.id).toBe("simulated-github-api");
  });

  it("runs no write while limited", async () => {
    let remaining: number | undefined = 60;
    const api = withSimulatedRateLimit(createSimulatedGithubApi(), {
      limitedFor: () => remaining,
    });
    const input = {
      token: GITHUB_TOKEN,
      repository: "sim-owner/notes-app",
      title: "Synthetic",
      body: "Synthetic body",
    };
    await expect(api.createIssue(input)).rejects.toBeInstanceOf(RateLimitError);
    remaining = undefined;
    const before = await api.listIssues({ ...input, state: "open" });
    const { number } = await api.createIssue(input);
    const after = await api.listIssues({ ...input, state: "open" });
    expect(after).toHaveLength(before.length + 1);
    expect(after.some((item) => item.number === number)).toBe(true);
  });

  it("limits the Gmail and Calendar simulators the same way", async () => {
    const limit = { limitedFor: () => 30 };
    const gmail = withSimulatedRateLimit(createSimulatedGmailApi(), limit);
    await expect(gmail.getProfile({ token: GOOGLE_TOKEN })).rejects.toMatchObject({
      code: "rate_limited",
      retryAfterSeconds: 30,
    });
    const calendar = withSimulatedRateLimit(createSimulatedCalendarApi(), limit);
    const window = {
      token: GOOGLE_TOKEN,
      from: "2026-01-01T00:00:00Z",
      to: "2026-01-02T00:00:00Z",
    };
    await expect(calendar.listEvents(window)).rejects.toBeInstanceOf(RateLimitError);
  });
});
