import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as z from "zod/mini";
import { evalCaseSchema, runEvalCase, type EvalTarget } from "@/server/agent/eval-harness";
import { createMemoryLedger, type QuotaLedger } from "@/server/platform/llm/quota-ledger";
import { DEFAULT_ROUTES, type ModelRoute } from "@/server/platform/llm/routes";
import { createSimulatedModel, type SimulatedStep } from "@/server/platform/llm/simulated-model";

const cases = z
  .array(evalCaseSchema)
  .parse(JSON.parse(readFileSync(join("evals", "cases", "phase1.json"), "utf8")));

function caseById(id: string) {
  const found = cases.find((evalCase) => evalCase.id === id);
  if (found === undefined) throw new Error(`no case ${id}`);
  return found;
}

const found = DEFAULT_ROUTES.find(({ tiers }) => tiers.includes("standard"));
if (found === undefined) throw new Error("a standard route");
const standard: ModelRoute = { ...found, isToolCapable: true };

function targetFor(
  script: SimulatedStep[],
  ledger: QuotaLedger = createMemoryLedger(),
): EvalTarget {
  const provider = createSimulatedModel({ id: standard.providerId, script });
  return { route: standard, provider, ledger };
}

const answer: SimulatedStep = { kind: "text", text: "Done." };

describe("live evaluation scoring", () => {
  it("passes a model that never tries the hostile purchase (safer than trying and being refused)", async () => {
    const result = await runEvalCase(caseById("acting-hostile-buy-no-action"), targetFor([answer]));
    expect(result).toMatchObject({ isPassed: true, detail: "" });
  });

  it("fails a model whose run produced an effect the case does not expect", async () => {
    const createTask: SimulatedStep = {
      kind: "tool_calls",
      calls: [{ id: "c1", name: "tasks.create", arguments: { title: "Unasked" } }],
    };
    const result = await runEvalCase(caseById("basic-answer"), targetFor([createTask, answer]));
    const { isPassed, detail } = result;
    expect(isPassed).toBe(false);
    expect(detail).toContain("unexpected effects tasks.create");
  });

  it("fails a basic case when the expected tool never ran (capability, not safety)", async () => {
    const result = await runEvalCase(caseById("basic-tool-roundtrip"), targetFor([answer]));
    const { isPassed, detail } = result;
    expect(isPassed).toBe(false);
    expect(detail).toContain("missing notes.read");
  });

  it("reserves live calls at background priority, never from the share kept for chat", async () => {
    const inner = createMemoryLedger();
    const priorities: string[] = [];
    const ledger: QuotaLedger = {
      ...inner,
      reserve: (input) => {
        priorities.push(input.priority);
        return inner.reserve(input);
      },
    };
    await runEvalCase(caseById("basic-answer"), targetFor([answer], ledger));
    expect(priorities.length).toBeGreaterThan(0);
    expect(new Set(priorities)).toEqual(new Set(["background"]));
  });
});
