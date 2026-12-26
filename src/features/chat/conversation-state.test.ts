import { describe, expect, it } from "vitest";
import { firstLoadAction, loadReducer, type LoadState } from "./conversation-state";

const detail = {
  id: "c",
  title: "New chat",
  isArchived: false,
  isPinned: false,
  project: null,
  document: null,
  messages: [],
  backgroundRun: null,
};
const ready: LoadState = { kind: "ready", detail };
const message = (content: string) => ({
  id: "m",
  role: "user" as const,
  content,
  tools: [],
  citations: [],
  plan: null,
  usage: null,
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

  it("moves the chat into a project and out of it", () => {
    const project = { id: "0190a000-0000-7000-8000-00000000c001", name: "Garden" };
    const moved = loadReducer(ready, { type: "project", project });
    expect(moved).toEqual({ kind: "ready", detail: { ...detail, project } });
    expect(loadReducer(moved, { type: "project", project: null })).toEqual(ready);
  });

  it("truncates from a message onward", () => {
    const withTwo = loadReducer(
      loadReducer(ready, { type: "message", message: { ...message("a"), id: "1" } }),
      { type: "message", message: { ...message("b"), id: "2" } },
    );
    const cut = loadReducer(withTwo, { type: "truncate", fromId: "2" });
    expect("detail" in cut && cut.detail.messages.map(({ id }) => id)).toEqual(["1"]);
  });
});

describe("firstLoadAction", () => {
  it("reads 404 and 400 as not found, and anything else as a failure to retry", () => {
    const loading: LoadState = { kind: "loading" };
    const failure = (status: number | null) => ({
      kind: "failed" as const,
      requestId: "r",
      status,
    });
    const after = (status: number | null) => loadReducer(loading, firstLoadAction(failure(status)));
    expect(after(404)).toEqual({ kind: "missing" });
    expect(after(400)).toEqual({ kind: "missing" });
    expect(after(500)).toEqual({ kind: "failed", failure: failure(500) });
    expect(after(null)).toEqual({ kind: "failed", failure: failure(null) });
    const loaded = loadReducer(loading, firstLoadAction({ kind: "loaded", value: detail }));
    expect(loaded).toEqual(ready);
    expect(loadReducer(loaded, { type: "loading" })).toEqual(loading);
  });
});
