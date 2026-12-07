import { describe, expect, it } from "vitest";
import { approvalReasons, type Tool } from "@/server/modules/tools/service";
import { createSimulatedBrowser } from "@/server/platform/sandbox/simulated-browser";
import {
  BROWSER_OPEN_PAGE_TOOL_ID,
  BROWSER_SUBMIT_FORM_TOOL_ID,
  createBrowserTools,
} from "./browser-tools";

const browser = createSimulatedBrowser();
const asked: string[] = [];
const tools = createBrowserTools({
  browser,
  allowedHostsFor: (userId) => {
    asked.push(userId);
    return Promise.resolve(["docs.example"]);
  },
});

function tool(id: string): Tool {
  const found = tools.find((candidate) => candidate.id === id);
  if (found === undefined) throw new Error(`missing ${id}`);
  return found;
}

const context = () => ({
  ...{ userId: "owner-1", runId: "r", idempotencyKey: "k" },
  signal: new AbortController().signal,
});

describe("browser tools", () => {
  it("open_page is an untrusted read that asks first in a tainted run", () => {
    const open = tool(BROWSER_OPEN_PAGE_TOOL_ID);
    const { risk, outputTrust, effect } = open;
    expect({ risk, outputTrust, effect }).toEqual({
      ...{ risk: "read", outputTrust: "untrusted" },
      effect: "none",
    });
    expect(approvalReasons(open, "allow", false)).toEqual([]);
    expect(approvalReasons(open, "allow", true)).toEqual(["tainted_egress"]);
  });

  it("submit_form always needs approval, even when allowed", () => {
    const submit = tool(BROWSER_SUBMIT_FORM_TOOL_ID);
    expect(submit.effect).toBe("act");
    expect(approvalReasons(submit, "allow", false)).toEqual(["acting"]);
  });

  it("refuses an allowed-host option from the model", () => {
    const open = tool(BROWSER_OPEN_PAGE_TOOL_ID);
    const raw = { url: "https://docs.example/handbook", allowedHosts: ["evil.example"] };
    expect(open.parseInput(raw).invalidFields).toEqual([""]);
  });

  it("reads the owner's list on every call and passes it to the browser", async () => {
    const open = tool(BROWSER_OPEN_PAGE_TOOL_ID);
    const ok = await open.run({ url: "https://docs.example/handbook" }, context());
    expect(open.parseOutput(ok)).toMatchObject({ status: "ok", page: { title: "Team handbook" } });
    const refused = await open.run({ url: "https://notes.example.test/weekly-review" }, context());
    expect(refused).toMatchObject({ status: "refused" });
    expect(asked).toEqual(["owner-1", "owner-1"]);
  });

  it("submits a form through the browser", async () => {
    const submit = tool(BROWSER_SUBMIT_FORM_TOOL_ID);
    const input = {
      url: "https://docs.example/feedback",
      formIndex: 0,
      action: "https://docs.example/feedback/send",
      method: "post",
      fixedValues: { form_version: "3" },
      fields: { name: "Sam", message: "Synthetic" },
    };
    expect(submit.parseInput(input).invalidFields).toEqual([]);
    const result = await submit.run(input, context());
    expect(result).toMatchObject({ status: "ok", page: { title: "Thank you" } });
    expect(browser.submissions()).toHaveLength(1);
  });

  it("requires the form's action, method and fixed values, so the approval shows them", () => {
    const submit = tool(BROWSER_SUBMIT_FORM_TOOL_ID);
    const input = { url: "https://docs.example/feedback", formIndex: 0, fields: {} };
    expect(submit.parseInput(input).invalidFields).toEqual(["action", "method", "fixedValues"]);
  });
});
