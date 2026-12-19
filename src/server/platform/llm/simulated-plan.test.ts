import { describe, expect, it } from "vitest";
import * as z from "zod/mini";
import { createSimulatedModel } from "./simulated-model";
import type { ModelRequest } from "./types";

const ASK = "Before your answer, write a plan inside <plan> and </plan> as JSON.";

function request(system: string, owner: string): ModelRequest {
  return {
    tier: "standard",
    dataClass: "personal",
    maxOutputTokens: 500,
    messages: [
      { role: "system", content: system },
      { role: "user", content: owner },
    ],
  };
}

describe("simulated plans", () => {
  it("starts the answer with a plan built from the parts of the request", async () => {
    const { text } = await createSimulatedModel().generate(
      request(ASK, "Plan the move: first book movers, then change the address everywhere"),
    );
    const [, json = ""] = /<plan>(.*?)<\/plan>/s.exec(text) ?? [];
    const stepsSchema = z.object({
      steps: z.array(z.object({ title: z.string(), dependsOn: z.array(z.int()) })),
    });
    const { steps } = stepsSchema.parse(JSON.parse(json));
    expect(steps.map(({ title }) => title)).toEqual([
      "Plan the move",
      "Book movers",
      "Change the address everywhere",
    ]);
    expect(steps.map(({ dependsOn }) => dependsOn)).toEqual([[], [1], [2]]);
    expect(text).toContain("Simulated reply to:");
  });

  it("uses general steps for a request without parts and adds no plan unless asked", async () => {
    const model = createSimulatedModel();
    expect((await model.generate(request(ASK, "Plan my week"))).text).toContain("Do the work");
    expect((await model.generate(request("You are Sage.", "Plan my week"))).text).not.toContain(
      "<plan>",
    );
  });
});
