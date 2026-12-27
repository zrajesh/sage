"use client";
/**
 * Conversation state for the chat screen: loads the history, sends a message, streams the reply,
 * stops it and answers again (or sends again a message the server never took). Mounted once per conversation (the screen is keyed by id).
 * Public: useConversation(id).
 */
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import type { ChatMessageView, Citation, Plan, ReplyUsage, ToolBlock } from "@/contracts/chat";
import { APPROVAL_DECIDED_EVENT } from "@/features/approvals/api";
import { announceChatsChanged } from "@/features/shell/chats-changed";
import { fetchConversation, loadConversation, startBackgroundReply, type SendBody } from "./api";
import type { ChatChange } from "./chat-actions";
import { isBackgroundActive } from "./background-notice";
import {
  firstLoadAction,
  loadReducer,
  type LoadAction,
  type LoadState,
} from "./conversation-state";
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

/** Local copy of the owner's message, the reply as it streams, and the unsent send Retry repeats. */
function useSend(input: {
  id: string;
  dispatch: (action: LoadAction) => void;
  setPhase: (phase: Phase) => void;
  reload: () => Promise<boolean>;
}) {
  const { id, dispatch, setPhase, reload } = input;
  const abortRef = useRef<AbortController | undefined>(undefined);
  // Leaving the conversation ends its reply.
  useEffect(
    () => () => {
      abortRef.current?.abort();
    },
    [id],
  );
  /** The latest send the server never took, with the id of its local copy; Retry sends it again. */
  const unsentRef = useRef<{ body: SendBody; localId: string } | undefined>(undefined);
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
      unsentRef.current = undefined;
      const { isSent } = await runReply({
        id,
        body,
        signal: controller.signal,
        handlers: {
          onPhase: setPhase,
          onUser: (serverId) => {
            // The saved message may have named the chat and moved it to the top of Recent.
            announceChatsChanged();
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
      if (!isSent && !controller.signal.aborted && localId !== undefined) {
        unsentRef.current = { body, localId };
      }
    },
    [id, reload, dispatch, setPhase],
  );
  /** Sends an unsent message again (its local copy is replaced), otherwise answers again. */
  const retry = useCallback(() => {
    const unsent = unsentRef.current;
    if (unsent === undefined) return run({ regenerate: true });
    const { body, localId } = unsent;
    dispatch({ type: "truncate", fromId: localId });
    return run(body);
  }, [run, dispatch]);
  const stop = useCallback(() => {
    abortRef.current?.abort();
  }, []);
  return { run, retry, stop };
}

export function useConversation(id: string) {
  const [load, dispatch] = useReducer(loadReducer, { kind: "loading" });
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  /** Bumped by Retry after a failed first read. */
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let isCurrent = true;
    void loadConversation(id).then((result) => {
      if (isCurrent) dispatch(firstLoadAction(result));
    });
    return () => {
      isCurrent = false;
    };
  }, [id, attempt]);

  const { reload, isWaiting } = useReload(id, load, dispatch);
  /** Applies a saved change from the header or the list row menu. */
  const apply = useCallback((change: ChatChange) => {
    dispatch(change);
  }, []);
  const { run, retry, stop } = useSend({ id, dispatch, setPhase, reload });

  return {
    load,
    phase,
    isWaiting,
    retryLoad: () => {
      dispatch({ type: "loading" });
      setAttempt((value) => value + 1);
    },
    moveToBackground: async (planMessageId?: string) => {
      if (!(await startBackgroundReply(id, planMessageId))) return false;
      setPhase({ kind: "idle" });
      return await reload();
    },
    send: (content: string) => run({ content }),
    edit: (messageId: string, content: string) => run({ content, editMessageId: messageId }),
    retry,
    stop,
    apply,
  };
}
