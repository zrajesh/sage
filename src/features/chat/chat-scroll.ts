"use client";
/**
 * Scroll behaviour of one chat (design 04, section 5): it opens at the newest message, a send
 * goes to the bottom, and a growing reply is followed only while the reader stays at the bottom,
 * so reading earlier messages is never interrupted. Public: useChatScroll, isNearBottom.
 */
import { useEffect, useRef } from "react";
import type { LoadState } from "./conversation-state";
import type { Phase } from "./run-reply";

/** Within this distance of the end, the reader counts as following the conversation. */
const FOLLOW_DISTANCE_PX = 96;

export function isNearBottom(view: {
  scrollTop: number;
  viewHeight: number;
  scrollHeight: number;
}): boolean {
  const { scrollTop, viewHeight, scrollHeight } = view;
  return scrollHeight - (scrollTop + viewHeight) <= FOLLOW_DISTANCE_PX;
}

const readerIsNearBottom = (): boolean =>
  isNearBottom({
    scrollTop: window.scrollY,
    viewHeight: window.innerHeight,
    scrollHeight: document.documentElement.scrollHeight,
  });

/** The page's end, not the last message's: the composer and the bottom bar stick over it. */
const scrollToEnd = () => {
  window.scrollTo({ top: document.documentElement.scrollHeight });
};

export function useChatScroll(load: LoadState, phase: Phase) {
  // Only a ready chat carries its detail.
  const detail = "detail" in load ? load.detail : null;
  const isReady = detail !== null;
  const messageCount = detail?.messages.length ?? 0;
  const isFollowing = useRef(true);
  const toEnd = () => {
    isFollowing.current = true;
    scrollToEnd();
  };
  useEffect(() => {
    const onScroll = () => {
      isFollowing.current = readerIsNearBottom();
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
    };
  }, []);
  // Opening the chat: the newest message.
  useEffect(() => {
    if (isReady) toEnd();
  }, [isReady]);
  // The owner sent something: show the start of the answer.
  const isStreaming = phase.kind === "streaming";
  useEffect(() => {
    if (isStreaming) toEnd();
  }, [isStreaming]);
  // The reply or the history grew: follow it only when the reader was at the bottom.
  useEffect(() => {
    if (isFollowing.current) scrollToEnd();
  }, [phase, messageCount]);
}
