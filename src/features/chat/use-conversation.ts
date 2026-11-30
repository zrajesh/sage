"use client";
/**
 * Conversation state for the chat screen: loads the history, sends a message, streams the reply,
 * stops it and answers again. Mounted once per conversation (the screen is keyed by id).
 * Public: useConversation(id).
 */
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import type { ChatMessageView, Citation, ToolBlock } from "@/contracts/chat";
import { fetchConversation, type SendBody } from "./api";
import { loadReducer } from "./conversation-state";
import { runReply, type Phase } from "./run-reply";

function localMessage(input: {
  role: ChatMessageView["role"];
  content: string;
  id?: string | undefined;
  citations?: Citation[];
  tools?: ToolBlock[];
}): ChatMessageView {
  const { role, content, id, citations = [], tools = [] } = input;
  return {
    id: id ?? crypto.randomUUID(),
    role,
    content,
    citations,
    tools,
    createdAt: new Date().toISOString(),
  };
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
          onReload: async () => {
            const detail = await fetchConversation(id);
            if (detail !== undefined) dispatch({ type: "loaded", detail });
            return detail !== undefined;
          },
          onReply: ({ id: replyId, text, citations, tools }) => {
            const message = localMessage({
              role: "assistant",
              content: text,
              id: replyId,
              citations,
              tools,
            });
            dispatch({ type: "message", message });
          },
        },
      });
    },
    [id],
  );

  return {
    load,
    phase,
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
