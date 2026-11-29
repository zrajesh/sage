import { describe, expect, it } from "vitest";
import { loadReducer, type LoadState } from "./conversation-state";

const detail = { id: "c", title: "New chat", isArchived: false, messages: [] };
const ready: LoadState = { kind: "ready", detail };
const message = (content: string) => ({
  id: "m",
  role: "user" as const,
  content,
  createdAt: "2026-03-10T08:00:00.000Z",
});

function titleOf(state: LoadState): string | undefined {
  return "detail" in state ? state.detail.title : undefined;
}

describe("loadReducer", () => {
  it("shows missing when the conversation did not load", () => {
    expect(loadReducer({ kind: "loading" }, { type: "loaded", detail: undefined })).toEqual({
      kind: "missing",
    });
  });

  it("names an untitled chat from the first owner message only", () => {
    const first = loadReducer(ready, { type: "message", message: message("Plan   my\nweek") });
    const second = loadReducer(first, { type: "message", message: message("Another") });
    expect(titleOf(first)).toBe("Plan my week");
    expect(titleOf(second)).toBe("Plan my week");
  });

  it("applies rename and archive", () => {
    const renamed = loadReducer(ready, { type: "title", title: "Budget" });
    const archived = loadReducer(renamed, { type: "archived", isArchived: true });
    expect(archived).toEqual({
      kind: "ready",
      detail: { ...detail, title: "Budget", isArchived: true },
    });
  });
});
