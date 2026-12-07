import { describe, expect, it } from "vitest";
import { approvalReasons } from "@/server/modules/tools/service";
import type { Sandbox } from "@/server/platform/sandbox/types";
import { createSandboxTools, SANDBOX_RUN_CODE_TOOL_ID } from "./tools";

const calls: unknown[] = [];
const sandbox: Sandbox = {
  runCode: (request) => {
    calls.push(request);
    const result = { exitCode: 0, stdout: "42\n", stderr: "", isTruncated: false };
    return Promise.resolve({ ...result, status: "ok", durationMs: 5 });
  },
};
const [tool] = createSandboxTools(sandbox);

describe("sandbox.run_code", () => {
  it("is a read whose output is untrusted", () => {
    const { id, risk, outputTrust, effect } = tool ?? {};
    expect({ id, risk, outputTrust, effect }).toEqual({
      ...{ id: SANDBOX_RUN_CODE_TOOL_ID, risk: "read" },
      ...{ outputTrust: "untrusted", effect: "none" },
    });
  });

  it("runs without asking in a clean run, and asks first in a tainted run", () => {
    if (tool === undefined) throw new Error("tool missing");
    expect(approvalReasons(tool, "allow", false)).toEqual([]);
    expect(approvalReasons(tool, "allow", true)).toEqual(["tainted_egress"]);
  });

  it("refuses network options and code over the size limit", () => {
    if (tool === undefined) throw new Error("tool missing");
    const base = { language: "javascript", code: "console.log(1)" };
    expect(tool.parseInput({ ...base, allowedHosts: ["docs.example.org"] }).invalidFields).toEqual([
      "",
    ]);
    expect(tool.parseInput({ ...base, code: "x".repeat(32 * 1024 + 1) }).invalidFields).toEqual([
      "code",
    ]);
    expect(tool.parseInput({ ...base, timeoutSeconds: 31 }).invalidFields).toEqual([
      "timeoutSeconds",
    ]);
  });

  it("passes no allowed hosts and the default time limit to the sandbox", async () => {
    if (tool === undefined) throw new Error("tool missing");
    const { input } = tool.parseInput({ language: "javascript", code: "console.log(42)" });
    const context = { userId: "u", runId: "r", idempotencyKey: "k" };
    await tool.run(input, { ...context, signal: new AbortController().signal });
    expect(calls).toMatchObject([{ allowedHosts: [], timeoutMs: 10_000 }]);
  });
});
