/** Security 4 rule 2 in the executor (ADR-171): a tainted run opens only the owner's addresses. */
import { describe, expect, it, vi } from "vitest";
import * as z from "zod/mini";
import { defineTool } from "./define-tool";
import { createRegistry } from "./registry";
import { createToolExecutor, memoryWriteLedger, type AuditEvent, type ToolCall } from "./service";

const PAGE = "https://docs.example.com/guide?a=1";

function opener(options: { ownerUrlField?: string; run?: () => void } = {}) {
  const { ownerUrlField = "url", run = () => undefined } = options;
  return defineTool({
    id: "page.open",
    version: 1,
    description: "open a page",
    input: z.object({ url: z.string() }),
    output: z.object({ ok: z.boolean() }),
    risk: "read",
    permission: "page:read",
    retry: { attempts: 1 },
    idempotency: "not_needed",
    audit: "action",
    timeoutMs: 200,
    outputTrust: "untrusted",
    hasEgress: true,
    effect: "none",
    ...(ownerUrlField === "" ? {} : { ownerUrlField }),
    execute: () => {
      run();
      return Promise.resolve({ ok: true });
    },
  });
}

function setup(tool: ReturnType<typeof opener>, granted: boolean) {
  const events: AuditEvent[] = [];
  const consume = vi.fn(() => Promise.resolve(granted));
  const executor = createToolExecutor({
    registry: createRegistry([tool]),
    permissions: { modeFor: () => Promise.resolve("allow") },
    sources: { isEnabled: () => Promise.resolve(true) },
    approvals: { consume },
    audit: (event) => {
      events.push(event);
      return Promise.resolve();
    },
    writes: memoryWriteLedger(),
  });
  return { executor, consume, events };
}

function opening(url: string, extra: Partial<ToolCall> = {}): ToolCall {
  const base = { userId: "u1", runId: "r1", toolId: "page.open", idempotencyKey: "k" };
  return { ...base, rawInput: { url }, isTainted: true, explicitRequest: false, ...extra };
}

describe("addresses from the owner (security 4 rule 2, ADR-171)", () => {
  it("refuses an address the owner did not write in a tainted run, before asking or running", async () => {
    const run = vi.fn();
    const { executor, consume, events } = setup(opener({ run }), true);
    const refused = { status: "refused", reason: "url_not_from_owner" };
    const changed = opening(`${PAGE}&leak=secret`, { ownerUrls: [PAGE] });
    expect(await executor.execute(changed)).toEqual(refused);
    expect(await executor.execute(opening(PAGE))).toEqual(refused);
    expect(run).not.toHaveBeenCalled();
    expect(consume).not.toHaveBeenCalled();
    expect(events.map(({ outcome }) => outcome)).toEqual(["refused", "refused"]);
  });

  it("lets a tainted run open the owner's address as written, still with approval", async () => {
    const { executor } = setup(opener(), false);
    const asWritten = opening("https://DOCS.example.com/guide?a=1", { ownerUrls: [PAGE] });
    expect(await executor.execute(asWritten)).toMatchObject({
      status: "needs_approval",
      reasons: ["tainted_egress"],
    });
    const { executor: approved } = setup(opener(), true);
    expect((await approved.execute(opening(PAGE, { ownerUrls: [PAGE] }))).status).toBe("ok");
  });

  it("leaves untainted runs and tools without an address field alone", async () => {
    const { executor } = setup(opener(), false);
    const clean = opening("https://elsewhere.example/", { isTainted: false });
    expect((await executor.execute(clean)).status).toBe("ok");
    const { executor: plain } = setup(opener({ ownerUrlField: "" }), true);
    expect((await plain.execute(opening("https://elsewhere.example/"))).status).toBe("ok");
  });
});
