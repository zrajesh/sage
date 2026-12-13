import { describe, expect, it } from "vitest";
import { planFrom } from "./plan";

const block = (value: unknown) => `<plan>${JSON.stringify(value)}</plan>`;
const steps = [
  { title: "Book movers", dependsOn: [], done: "A moving date is confirmed" },
  { title: "Change the address", dependsOn: [1], done: "Bank and post use the new address" },
];

describe("plans in model answers (AGT-3)", () => {
  it("reads a plan with numbered steps, dependencies and completion criteria", () => {
    const { plan, text } = planFrom(`${block({ steps })}\n\nHere is how to start.`);
    expect(text).toBe("Here is how to start.");
    expect(plan?.steps).toEqual([
      { number: 1, title: "Book movers", dependsOn: [], done: "A moving date is confirmed" },
      { number: 2, title: "Change the address", dependsOn: [1], done: steps[1]?.done },
    ]);
  });

  it("keeps only dependencies on earlier steps, each once", () => {
    const loops = [
      { title: "A", dependsOn: [1, 2, 9, -1], done: "a" },
      { title: "B", dependsOn: [1, 1, 2, 3], done: "b" },
      { title: "C", dependsOn: [2, 1], done: "c" },
    ];
    const { plan } = planFrom(block({ steps: loops }));
    expect(plan?.steps.map(({ dependsOn }) => dependsOn)).toEqual([[], [1], [1, 2]]);
  });

  it("drops a malformed, oversized or hostile block and never shows its text", () => {
    const bad = [
      "<plan>not json</plan>Answer.",
      `${block({ steps: [steps[0]] })}Answer.`,
      `${block({ steps: Array.from({ length: 9 }, () => steps[0]) })}Answer.`,
      `${block({ steps: [{ ...steps[0], title: "x".repeat(161) }, steps[1]] })}Answer.`,
      `<plan>${"[".repeat(7000)}</plan>Answer.`,
      'Answer.<plan>{"steps":[',
    ];
    for (const text of bad) {
      expect(planFrom(text)).toEqual({ plan: null, text: "Answer." });
    }
  });

  it("leaves an answer without a plan unchanged", () => {
    expect(planFrom("Just an answer.")).toEqual({ plan: null, text: "Just an answer." });
  });
});
