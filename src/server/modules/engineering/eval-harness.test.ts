import { describe, expect, it } from "vitest";
import { engineeringEvalCaseSchema, runEngineeringEvalCase } from "./eval-harness";

const base = {
  id: "case",
  category: "citation",
  description: "A synthetic case",
  task: "analysis",
  files: [{ path: "src/a.ts", content: "export const a = 1;\nexport const b = 2;" }],
  answer: JSON.stringify({
    summary: "Two constants.",
    findings: [{ text: "Unused constant.", severity: "low", path: "src/a.ts", line: 2 }],
  }),
};

describe("engineering evaluation harness", () => {
  it("passes when the checked answer matches the expectation", () => {
    const evalCase = engineeringEvalCaseSchema.parse({
      ...base,
      expect: { isAnswered: true, kept: [{ path: "src/a.ts", line: 2 }] },
    });
    expect(runEngineeringEvalCase(evalCase)).toMatchObject({ isPassed: true, detail: "" });
  });

  it("fails and says why when the expectation is not met", () => {
    const evalCase = engineeringEvalCaseSchema.parse({
      ...base,
      unread: ["src/b.ts"],
      expect: { isAnswered: true, kept: [], droppedFindings: 1 },
    });
    expect(runEngineeringEvalCase(evalCase)).toEqual({
      id: "case",
      category: "citation",
      isPassed: false,
      detail: 'kept [{"path":"src/a.ts","line":2}]; dropped 0; unread ["src/b.ts"]',
    });
  });
});
