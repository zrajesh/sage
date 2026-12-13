"use client";
/**
 * Conversation state for the chat screen: loads the history, sends a message, streams the reply,
 * stops it and answers again. Mounted once per conversation (the screen is keyed by id).
 * Public: useConversation(id).
 */
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import type { ChatMessageView, Citation, Plan, ReplyUsage, ToolBlock } from "@/contracts/chat";
import { APPROVAL_DECIDED_EVENT } from "@/features/approvals/api";
import { fetchConversation, startBackgroundReply, type SendBody } from "./api";
import { isBackgroundActive } from "./background-notice";
import { loadReducer, type LoadAction, type LoadState } from "./conversation-state";
import { runReply, type Phase } from "./run-reply";

function localMessage(input: {
  role: ChatMessageView["role"];
  content: string;
  id?: string | undefined;
  citations?: Citation[];
  tools?: ToolBlock[];
  plan?: Plan | null;
  usage?: ReplyUsage | null;
}): ChatMessageView {
  const { role, content, id, citations = [], tools = [], plan = null, usage = null } = input;
  return {
    id: id ?? crypto.randomUUID(),
    role,
    content,
    citations,
    tools,
    plan,
    usage,
    createdAt: new Date().toISOString(),
  };
}

/** While a background run answers this chat, the history is reloaded until the answer arrives. */
const BACKGROUND_POLL_MS = 5000;

/**
 * Reloads the saved history on demand, and every few seconds while a background run answers the
 * chat. Returns the reload and whether a background run is answering.
 */
function useReload(id: string, load: LoadState, dispatch: (action: LoadAction) => void) {
  const reload = useCallback(async () => {
    const detail = await fetchConversation(id);
    if (detail !== undefined) dispatch({ type: "loaded", detail });
    return detail !== undefined;
  }, [id, dispatch]);
  const isWaiting = "detail" in load && isBackgroundActive(load.detail.backgroundRun);
  useEffect(() => {
    if (!isWaiting) return undefined;
    const timer = setInterval(() => void reload(), BACKGROUND_POLL_MS);
    return () => {
      clearInterval(timer);
    };
  }, [isWaiting, reload]);
  // A decision on one of this chat's approvals (here or in the approvals sheet) adds a follow-up.
  useEffect(() => {
    const onDecided = () => void reload();
    window.addEventListener(APPROVAL_DECIDED_EVENT, onDecided);
    return () => {
      window.removeEventListener(APPROVAL_DECIDED_EVENT, onDecided);
    };
  }, [reload]);
  return { reload, isWaiting };
}

export function useConversation(id: string) {
  const [load, dispatch] = useReducer(loadReducer, { kind: "loading" });
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const abortRef = useRef<AbortController | undefined>(undefined);

  useEffect(() => {
    let isCurrent = true;
    void fetchConversation(id).then((detail) => {
      if (isCurrent) dispatch({ type: "loaded", detail });
    });
    return () => {
      isCurrent = false;
      abortRef.current?.abort();
    };
  }, [id]);

  const { reload, isWaiting } = useReload(id, load, dispatch);

  const run = useCallback(
    async (body: SendBody) => {
      const controller = new AbortController();
      abortRef.current = controller;
      let localId: string | undefined;
      if ("content" in body) {
        const { content, editMessageId } = body;
        if (editMessageId !== undefined) {
          dispatch({ type: "truncate", fromId: editMessageId });
        }
        const message = localMessage({ role: "user", content });
        localId = message.id;
        dispatch({ type: "message", message });
      }
      await runReply({
        id,
        body,
        signal: controller.signal,
        handlers: {
          onPhase: setPhase,
          onUser: (serverId) => {
            if (localId !== undefined)
              dispatch({ type: "renamed", fromId: localId, toId: serverId });
          },
          onReload: reload,
          onReply: ({ id: replyId, text, citations, tools, plan, usage }) => {
            const message = localMessage({
              role: "assistant",
              content: text,
              id: replyId,
              citations,
              tools,
              plan,
              usage,
            });
            dispatch({ type: "message", message });
          },
        },
      });
    },
    [id, reload],
  );

  return {
    load,
    phase,
    isWaiting,
    moveToBackground: async (planMessageId?: string) => {
      if (!(await startBackgroundReply(id, planMessageId))) return false;
      setPhase({ kind: "idle" });
      return await reload();
    },
    send: (content: string) => run({ content }),
    edit: (messageId: string, content: string) => run({ content, editMessageId: messageId }),
    retry: () => run({ regenerate: true }),
    stop: () => {
      abortRef.current?.abort();
    },
    rename: (title: string) => {
      dispatch({ type: "title", title });
    },
    setArchived: (isArchived: boolean) => {
      dispatch({ type: "archived", isArchived });
    },
  };
}
