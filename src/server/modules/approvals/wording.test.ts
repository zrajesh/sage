import { describe, expect, it } from "vitest";
import { actionSentence, requesterItem, untrustedSourceLabels } from "./wording";

describe("approval wording (TOOL-4)", () => {
  it("says the action in the owner's words, never the tool ID", () => {
    expect(actionSentence("gmail.send", "gmail.send")).toBe("Send mail");
    expect(actionSentence("calendar.create_event", "")).toBe("Create an event");
    expect(actionSentence("browser.submit_form", "browser.submit_form")).toBe(
      "Submit forms on allowed sites",
    );
    expect(actionSentence("mcp.srv1.add_row", "mcp.srv1.add_row")).toBe(
      "Use “add_row” from a connected MCP server",
    );
    expect(actionSentence("unknown.tool", "unknown.tool")).toBe("Use a connected tool");
  });

  it("names the target when the request has one", () => {
    expect(actionSentence("tasks.create", "Buy synthetic milk")).toBe(
      "Create a task: “Buy synthetic milk”",
    );
  });

  it("names the chat or the run that asked, with a link to it", () => {
    const chat = { kind: "chat", conversationId: "c1", title: "Trip plans" } as const;
    expect(requesterItem(chat)).toEqual({
      kind: "chat",
      label: "Chat “Trip plans”",
      href: "/chat/c1",
    });
    expect(requesterItem({ ...chat, title: " " })).toMatchObject({ label: "Chat “Untitled chat”" });
    expect(requesterItem({ kind: "run", runId: "r1" })).toEqual({
      kind: "run",
      label: "A background run",
      href: "/activity/runs/r1",
    });
  });

  it("names each kind of untrusted content read once, in words, never as a tool ID", () => {
    expect(
      untrustedSourceLabels([
        "gmail.read_thread",
        "gmail.search",
        "mcp.srv1.lookup",
        "browser.open_page",
        "unknown.tool",
      ]),
    ).toEqual([
      "Email",
      "Results from a connected MCP server",
      "Web pages",
      "Results from a connected tool",
    ]);
    expect(untrustedSourceLabels([])).toEqual([]);
  });
});
