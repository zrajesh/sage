import { describe, expect, it } from "vitest";
import * as z from "zod/mini";
import type { SimulatedStep } from "@/server/platform/llm/simulated-model";
import { call, setup } from "./loop-fixture";
import { NOT_RUN, revisionNote } from "./revision";
import { CHAT_LIMITS, type RunState } from "./types";

const calls = (...list: [string, string, Record<string, unknown>][]): SimulatedStep => ({
  kind: "tool_calls",
  calls: list.map(([id, name, args]) => ({ id, name, arguments: args })),
});

const resultSchema = z.record(z.string(), z.unknown());

/** The ids of the calls that have a result, in order. */
function answeredIds(state: RunState): string[] {
  return state.messages.flatMap((message) => {
    const { role } = message;
    return role === "tool" ? [message.toolCallId] : [];
  });
}

function toolResult(state: RunState, id: string): Record<string, unknown> {
  const message = state.messages.find((entry) => {
    const { role } = entry;
    return role === "tool" && entry.toolCallId === id;
  });
  return resultSchema.parse(JSON.parse(message?.content ?? "{}"));
}

describe("plan revision after failed steps", () => {
  it("leaves the calls planned after a failed one unrun and asks for a revised plan", async () => {
    const { run } = setup([
      calls(["c1", "tasks.create", {}], ["c2", "notes.read", { q: "after" }]),
      call("c3", "notes.read", { q: "another way" }),
      { kind: "text", text: "Done another way" },
    ]);
    const { outcome, state } = await run();
    const { summaries, revisions } = state;
    expect(outcome).toEqual({ status: "completed", text: "Done another way" });
    expect(summaries).toEqual([
      { toolId: "tasks.create", status: "failed" },
      { toolId: "notes.read", status: NOT_RUN },
      { toolId: "notes.read", status: "ok" },
    ]);
    const revise = revisionNote(1, CHAT_LIMITS);
    expect(toolResult(state, "c1")).toMatchObject({ error: "failed", revise });
    expect(toolResult(state, "c2")).toEqual({ error: NOT_RUN });
    expect(revisions).toEqual([
      { iteration: 1, toolId: "tasks.create", status: "failed", notRun: ["notes.read"] },
    ]);
  });

  it("answers every planned call, so each call the model made has a result", async () => {
    const { run } = setup([
      calls(["c1", "nope.tool", {}], ["c2", "notes.read", { q: "a" }], ["c3", "mail.read", {}]),
      { kind: "text", text: "Could not" },
    ]);
    const { state } = await run();
    expect(answeredIds(state)).toEqual(["c1", "c2", "c3"]);
    expect(state.toolCallCount).toBe(0);
  });

  it("does not count successful steps as revisions", async () => {
    const { run } = setup([
      calls(["c1", "notes.read", { q: "a" }], ["c2", "notes.read", { q: "b" }]),
      { kind: "text", text: "Done" },
    ]);
    const { state } = await run();
    expect(state.revisions).toEqual([]);
    expect(toolResult(state, "c1")).not.toHaveProperty("revise");
  });

  it("withdraws the tools once revisions are used up, so the model can only report", async () => {
    const limits = { ...CHAT_LIMITS, maxPlanRevisions: 1 };
    const report = "Done: nothing. Failed: creating the task. Unfinished: all of it.";
    const { run } = setup(
      [call("c1", "tasks.create", {}), call("c2", "nope.tool", {}), { kind: "text", text: report }],
      { limits },
    );
    const { outcome, state } = await run();
    expect(outcome).toEqual({ status: "completed", text: report });
    expect(state.revisions).toHaveLength(2);
    expect(toolResult(state, "c1").revise).toContain("Revisions left after this one: 0");
    expect(toolResult(state, "c2").revise).toContain("no plan revisions are left");
  });

  it("stops honestly when the model keeps calling tools after its revisions are used up", async () => {
    const limits = { ...CHAT_LIMITS, maxPlanRevisions: 0 };
    const { run } = setup(
      [call("c1", "tasks.create", {}), call("c2", "tasks.create", {}), { kind: "text", text: "x" }],
      { limits },
    );
    const { outcome, state } = await run();
    expect(outcome).toEqual({ status: "limit_reached", limit: "plan_revisions" });
    expect(state.summaries).toEqual([{ toolId: "tasks.create", status: "failed" }]);
  });

  it("never retries a failed call on its own", async () => {
    const { run } = setup([
      call("c1", "tasks.create", {}),
      { kind: "text", text: "The task could not be created." },
    ]);
    const { state } = await run();
    expect(state.summaries).toEqual([{ toolId: "tasks.create", status: "failed" }]);
  });
});
