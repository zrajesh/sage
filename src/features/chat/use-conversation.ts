"use client";
/**
 * Conversation state for the chat screen: loads the history, sends a message, streams the reply,
 * stops it and answers again. Mounted once per conversation (the screen is keyed by id).
 * Public: useConversation(id).
 */
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import type { ChatMessageView } from "@/contracts/chat";
import { fetchConversation } from "./api";
import { loadReducer } from "./conversation-state";
import { runReply, type Phase } from "./run-reply";

function localMessage(role: ChatMessageView["role"], content: string, id: string | undefined) {
  return { id: id ?? crypto.randomUUID(), role, content, createdAt: new Date().toISOString() };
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
    async (body: { content: string } | { regenerate: true }) => {
      const controller = new AbortController();
      abortRef.current = controller;
      if ("content" in body) {
        const message = localMessage("user", body.content, undefined);
        dispatch({ type: "message", message });
      }
      await runReply({
        id,
        body,
        signal: controller.signal,
        handlers: {
          onPhase: setPhase,
          onReload: async () => {
            const detail = await fetchConversation(id);
            if (detail !== undefined) dispatch({ type: "loaded", detail });
            return detail !== undefined;
          },
          onReply: ({ id: replyId, text }) => {
            dispatch({ type: "message", message: localMessage("assistant", text, replyId) });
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
