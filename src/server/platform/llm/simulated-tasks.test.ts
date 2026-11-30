import { describe, expect, it } from "vitest";
import { simulatedTaskCall } from "./simulated-tasks";
import type { ModelRequest } from "./types";

const TOOLS = [{ name: "tasks.create", description: "", parameters: {} }];

function request(text: string, projects: string[] = [], tools = TOOLS): ModelRequest {
  const list = projects.map((name) => `- ${name}`).join("\n");
  return {
    tier: "standard",
    dataClass: "personal",
    maxOutputTokens: 100,
    tools,
    messages: [
      { role: "system", content: `Rules\n\n<projects>\n${list}\n</projects>` },
      { role: "user", content: text },
    ],
  };
}

describe("simulated task calls", () => {
  it("reads the acceptance case as one task with project and timeframe", () => {
    const call = simulatedTaskCall(
      request("Review the onboarding flow this weekend", ["Onboarding", "Garden"]),
    );
    expect(call?.arguments).toEqual({
      title: "Review the onboarding flow",
      project: "Onboarding",
      timeframe: "this weekend",
    });
  });

  it("names no project when two listed projects fit equally", () => {
    const call = simulatedTaskCall(
      request("Review the onboarding flow this weekend", ["Onboarding web", "Onboarding app"]),
    );
    expect(call?.arguments).toEqual({
      title: "Review the onboarding flow",
      timeframe: "this weekend",
    });
  });

  it("handles explicit requests, with and without a timeframe", () => {
    expect(simulatedTaskCall(request("Add a task to call the plumber"))?.arguments).toEqual({
      title: "Call the plumber",
    });
    expect(simulatedTaskCall(request("Remind me to water plants next Friday"))?.arguments).toEqual({
      title: "Water plants",
      timeframe: "next Friday",
    });
  });

  it("leaves questions, statements and requests without the tool alone", () => {
    expect(simulatedTaskCall(request("What should I do this weekend?"))).toBeUndefined();
    expect(simulatedTaskCall(request("I am resting this weekend"))).toBeUndefined();
    expect(simulatedTaskCall(request("Tell me a story"))).toBeUndefined();
    expect(simulatedTaskCall(request("Add a task to pay rent", [], []))).toBeUndefined();
  });
});
