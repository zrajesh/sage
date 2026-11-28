import { waitForHook, waitForSleep } from "@workflow/vitest";
import { getRun, resumeHook, start } from "workflow/api";
import { describe, expect, it } from "vitest";
import { spikeWorkflow } from "./spike-workflow";

describe("local workflow engine", () => {
  it("waits on a hook, sleeps for an hour without compute, and resumes when woken", async () => {
    const run = await start(spikeWorkflow, ["a"]);
    const { runId, returnValue } = run;
    await waitForHook(run, { token: "spike:a" });
    await resumeHook("spike:a", { decision: "go" });
    const sleepId = await waitForSleep(run);
    await getRun(runId).wakeUp({ correlationIds: [sleepId] });
    expect(await returnValue).toEqual({ label: "a", decision: "go" });
  });

  it("can be cancelled while waiting on a hook", async () => {
    const run = await start(spikeWorkflow, ["b"]);
    const { runId, returnValue } = run;
    await waitForHook(run, { token: "spike:b" });
    await getRun(runId).cancel();
    await expect(returnValue).rejects.toThrow();
    expect(await getRun(runId).status).toBe("cancelled");
  });
});
