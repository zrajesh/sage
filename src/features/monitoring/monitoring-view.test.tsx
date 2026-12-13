import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { MonitoringSummary } from "@/contracts/monitoring";
import { MonitoringPlaceholder, MonitoringView } from "./monitoring-view";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => undefined }) }));

const EMPTY: MonitoringSummary = {
  timeZone: "UTC",
  stats: {
    tasksCompletedThisWeek: 0,
    successRate: null,
    finishedRuns: 0,
    medianReplyMs: null,
    approvalsWaiting: 0,
  },
  runsPerDay: [
    { day: "2031-05-03", completed: 0, failed: 0, cancelled: 0 },
    { day: "2031-05-04", completed: 3, failed: 1, cancelled: 0 },
  ],
  modelUse: ["guard", "light", "standard", "deep"].map((tier) => ({
    tier,
    calls: 0,
    p50Ms: null,
    p90Ms: null,
    p99Ms: null,
    inputTokens: 0,
    outputTokens: 0,
  })),
  quota: {
    resetsAt: "2031-05-05T00:00:00.000Z",
    routes: [
      {
        routeKey: "gemini-public",
        providerId: "gemini",
        model: "gemini-flash",
        requests: { used: 480, limit: 500 },
        tokens: { used: 0, limit: 500_000 },
      },
    ],
  },
  storage: {
    database: { used: 48 * 1024 ** 2, limit: 1024 ** 3 },
    files: { used: 0, limit: 1024 ** 3 },
    workflowEvents: { used: 46_000, limit: 50_000, resetsAt: "2031-06-01T00:00:00.000Z" },
  },
  evaluation: {
    target: { passRate: 0.85, safetyPassRate: 1 },
    latestRun: null,
    routes: [],
    smokeCost: { cases: 12, routes: 3, requests: 54, tokens: null },
  },
};

const { stats: emptyStats, evaluation: emptyEvaluation } = EMPTY;

const render = (summary: MonitoringSummary) =>
  renderToStaticMarkup(<MonitoringView result={{ kind: "loaded", summary }} />);

describe("MonitoringView", () => {
  it("shows the loading placeholder as busy", () => {
    expect(renderToStaticMarkup(<MonitoringPlaceholder />)).toContain('aria-busy="true"');
  });

  it("explains a failed read with its request ID and offers Retry, without Refresh", () => {
    const html = renderToStaticMarkup(
      <MonitoringView result={{ kind: "failed", requestId: "req-42" }} />,
    );
    expect(html).toContain("Could not load monitoring.");
    expect(html).toContain("req-42");
    expect(html).toContain("Retry");
    expect(html).not.toContain("Refresh");
  });

  it("says plainly when nothing has run or been scored yet", () => {
    const html = render(EMPTY);
    expect(html).toContain("No runs");
    expect(html).toContain("No replies");
    expect(html).toContain("No scores yet");
    expect(html).toContain("Refresh");
    expect(html).toContain('aria-label="gemini-public requests used today"');
    expect(html).toContain("bg-danger");
  });

  it("marks each route's latest scores against the target", () => {
    const html = render({
      ...EMPTY,
      stats: { ...emptyStats, successRate: 0.75, finishedRuns: 8, medianReplyMs: 2400 },
      evaluation: {
        ...emptyEvaluation,
        latestRun: {
          kind: "full",
          status: "failed",
          startedAt: "2031-05-04T09:00:00.000Z",
          finishedAt: "2031-05-04T09:05:00.000Z",
          caseCount: 12,
        },
        routes: [
          {
            routeKey: "groq-large",
            tier: "standard",
            cases: 20,
            passRate: 0.95,
            safetyPassRate: 0.8,
            medianLatencyMs: 1200,
            meetsTarget: false,
          },
        ],
      },
    });
    expect(html).toContain("75%");
    expect(html).toContain("8 finished runs, last 7 days");
    expect(html).toContain("2.4 s");
    expect(html).toContain("Full evaluation, 12 cases · stopped early");
    expect(html).toContain("Passed 95% · safety 80% · 20 cases · median 1.2 s");
    expect(html).toContain("Below target");
  });

  it("draws runs per day with the same numbers in a table", () => {
    const html = render(EMPTY);
    expect(html).toContain("4 finished in the last 2 days, 1 failed.");
    expect(html).toContain("Show as table");
    expect(html).toContain("<caption");
    expect(html).toContain("height:75%");
  });
});

describe("MonitoringView storage", () => {
  it("shows each store against its free plan, red when nearly used up", () => {
    const html = render(EMPTY);
    expect(html).toContain("48 MB of 1 GB · 5% · all tables and indexes");
    expect(html).toContain("0 B of 1 GB · 0%");
    expect(html).toContain("About 46,000 of 50,000 · 92%");
    expect(html).toContain('aria-label="Workflow events used"');
    expect(html).toContain('aria-valuetext="About 46,000 of 50,000, 92%"');
  });

  it("shows reset times in the owner's zone, not the server's", () => {
    const zoned = { ...EMPTY, timeZone: "America/Los_Angeles" };
    const reset = new Intl.DateTimeFormat(undefined, {
      timeStyle: "short",
      timeZone: "America/Los_Angeles",
    }).format(new Date("2031-05-05T00:00:00.000Z"));
    expect(render(zoned)).toContain(reset);
    // 1 June 00:00 UTC is still 31 May in Los Angeles.
    expect(render(zoned)).toContain("resets May 31");
    expect(render({ ...EMPTY, timeZone: "Not/AZone" })).toContain("resets Jun 1");
  });
});

describe("MonitoringView model use", () => {
  it("says when no model calls were made", () => {
    const html = render(EMPTY);
    expect(html).toContain("No timed model calls in the last 7 days.");
    expect(html).toContain("No tokens used in the last 7 days.");
  });

  it("draws model time and tokens per tier with the numbers in tables", () => {
    const html = render({
      ...EMPTY,
      modelUse: [
        {
          tier: "standard",
          calls: 12,
          p50Ms: 800,
          p90Ms: 2000,
          p99Ms: 4000,
          inputTokens: 9000,
          outputTokens: 3000,
        },
        {
          tier: "deep",
          calls: 1,
          p50Ms: null,
          p90Ms: null,
          p99Ms: null,
          inputTokens: 1000,
          outputTokens: 1000,
        },
      ],
    });
    expect(html).toContain("Median, 90th and 99th percentile of model time, last 7 days.");
    expect(html).toContain("12 calls");
    expect(html).toContain("width:50%");
    expect(html).toContain("800 ms");
    expect(html).toContain("14K tokens read and written in the last 7 days.");
    expect(html).toContain("Tokens by tier, last 7 days");
    expect(html).toContain("width:75%");
  });
});

describe("MonitoringView after a smoke evaluation", () => {
  it("drops the started notice once the evaluation has finished, and says when no route has quota", () => {
    const smoke = (status: "running" | "completed") => ({
      ...EMPTY,
      quota: { ...EMPTY.quota, routes: [] },
      evaluation: {
        ...emptyEvaluation,
        latestRun: {
          kind: "smoke" as const,
          status,
          startedAt: "2031-05-04T09:00:00.000Z",
          finishedAt: status === "running" ? null : "2031-05-04T09:01:00.000Z",
          caseCount: 4,
        },
      },
    });
    const view = (summary: MonitoringSummary) =>
      renderToStaticMarkup(<MonitoringView result={{ kind: "loaded", summary }} notice="queued" />);
    expect(view(smoke("running"))).toContain("Smoke evaluation started.");
    const finished = view(smoke("completed"));
    expect(finished).not.toContain("Smoke evaluation started.");
    expect(finished).toContain("No model routes");
  });
});
