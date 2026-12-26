/** Pure state for one open conversation: loading, the history, and header changes. */
import type { ChatMessageView, ChatProject, ConversationDetail } from "@/contracts/chat";
import type { LoadFailure, LoadResult } from "@/features/shell/load-result";

export const DEFAULT_TITLE = "New chat";
const TITLE_LENGTH = 60;

export type LoadState =
  | { kind: "loading" }
  | { kind: "missing" }
  | { kind: "failed"; failure: LoadFailure }
  | { kind: "ready"; detail: ConversationDetail };

export type LoadAction =
  | { type: "loaded"; detail: ConversationDetail | undefined }
  /** The first read failed for a reason other than not found; the screen offers Retry. */
  | { type: "failed"; failure: LoadFailure }
  | { type: "loading" }
  | { type: "message"; message: ChatMessageView }
  | { type: "truncate"; fromId: string }
  | { type: "renamed"; fromId: string; toId: string }
  | { type: "title"; title: string }
  | { type: "archived"; isArchived: boolean }
  | { type: "pinned"; isPinned: boolean }
  | { type: "project"; project: ChatProject | null };

/** The first owner message names an untitled chat, matching what the server stores. */
function titleAfter(detail: ConversationDetail, message: ChatMessageView): string {
  const { title, messages } = detail;
  const { role, content } = message;
  const isFirst = role === "user" && messages.length === 0 && title === DEFAULT_TITLE;
  return isFirst ? content.replace(/\s+/g, " ").slice(0, TITLE_LENGTH) : title;
}

/** What the first read means: the chat, not found (a 404 or a malformed id), or a failure. */
export function firstLoadAction(result: LoadResult<ConversationDetail>): LoadAction {
  if (result.kind === "loaded") {
    const { value: detail } = result;
    return { type: "loaded", detail };
  }
  const { status } = result;
  return status === 404 || status === 400
    ? { type: "loaded", detail: undefined }
    : { type: "failed", failure: result };
}

export function loadReducer(state: LoadState, action: LoadAction): LoadState {
  if (action.type === "loaded") {
    const { detail } = action;
    return detail === undefined ? { kind: "missing" } : { kind: "ready", detail };
  }
  if (action.type === "failed") {
    const { failure } = action;
    return { kind: "failed", failure };
  }
  if (action.type === "loading") return { kind: "loading" };
  if (state.kind !== "ready") {
    return state;
  }
  const { detail } = state;
  switch (action.type) {
    case "message": {
      const { message } = action;
      const messages = [...detail.messages, message];
      return { kind: "ready", detail: { ...detail, title: titleAfter(detail, message), messages } };
    }
    case "renamed": {
      const { fromId, toId } = action;
      const messages = detail.messages.map((m) => (m.id === fromId ? { ...m, id: toId } : m));
      return { kind: "ready", detail: { ...detail, messages } };
    }
    case "truncate": {
      const { fromId } = action;
      const index = detail.messages.findIndex(({ id }) => id === fromId);
      const messages = index < 0 ? detail.messages : detail.messages.slice(0, index);
      return { kind: "ready", detail: { ...detail, messages } };
    }
    case "title": {
      const { title } = action;
      return { kind: "ready", detail: { ...detail, title } };
    }
    case "archived": {
      // Archiving unpins, as the server does.
      const { isArchived } = action;
      const change = isArchived ? { isArchived, isPinned: false } : { isArchived };
      return { kind: "ready", detail: { ...detail, ...change } };
    }
    case "pinned": {
      const { isPinned } = action;
      return { kind: "ready", detail: { ...detail, isPinned } };
    }
    case "project": {
      const { project } = action;
      return { kind: "ready", detail: { ...detail, project } };
    }
  }
}
