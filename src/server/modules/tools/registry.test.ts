import * as z from "zod/mini";
import { describe, expect, it } from "vitest";
import { defineTool } from "./define-tool";
import { createRegistry, modelToolsOf } from "./registry";

const tool = defineTool({
  id: "notes.find",
  version: 1,
  description: "Find a synthetic note.",
  input: z.object({ q: z.string().check(z.minLength(1)), limit: z.optional(z.int()) }),
  output: z.object({ ids: z.array(z.string()) }),
  risk: "read",
  permission: "notes:read",
  retry: { attempts: 1 },
  idempotency: "not_needed",
  audit: "outcome",
  timeoutMs: 100,
  outputTrust: "trusted",
  hasEgress: false,
  effect: "none",
  execute: () => Promise.resolve({ ids: [] }),
});

describe("tool registry", () => {
  it("refuses a tool registered twice", () => {
    expect(() => createRegistry([tool, tool])).toThrow("Tool registered twice: notes.find");
  });

  it("offers a tool to a model with its input as JSON Schema", () => {
    const [offered] = modelToolsOf([tool]);
    expect(offered).toMatchObject({
      name: "notes.find",
      description: "Find a synthetic note.",
      parameters: {
        type: "object",
        properties: { q: { type: "string", minLength: 1 }, limit: { type: "integer" } },
        required: ["q"],
      },
    });
  });
});
