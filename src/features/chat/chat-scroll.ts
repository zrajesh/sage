"use client";
/**
 * Scroll behaviour of one chat (design 04, section 5): it opens at the newest message, a send
 * goes to the bottom, and a growing reply is followed only while the reader stays at the bottom,
 * so reading earlier messages is never interrupted. Public: useChatScroll, isNearBottom, stillFollowing.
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

/**
 * Whether a growing reply may pull the page down. The scroll event that says the reader left
 * arrives a frame late, so a reader who scrolled up since the last known following position
 * counts as gone even before that event: growth below never lowers the scroll position.
 */
export function stillFollowing(view: {
  wasFollowing: boolean;
  scrollTop: number;
  followTop: number;
}): boolean {
  const { wasFollowing, scrollTop, followTop } = view;
  return wasFollowing && scrollTop >= followTop - FOLLOW_DISTANCE_PX;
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

type Reader = {
  isFollowing: boolean;
  followTop: number;
};

const follow = (reader: Reader) => {
  scrollToEnd();
  reader.followTop = window.scrollY;
};

const toEnd = (reader: Reader) => {
  reader.isFollowing = true;
  follow(reader);
};

export function useChatScroll(load: LoadState, phase: Phase) {
  // Only a ready chat carries its detail.
  const detail = "detail" in load ? load.detail : null;
  const isReady = detail !== null;
  const messageCount = detail?.messages.length ?? 0;
  // Whether the reader follows, and the scroll position when they last were known to.
  const reader = useRef<Reader>({ isFollowing: true, followTop: 0 });
  useEffect(() => {
    const onScroll = () => {
      const isNear = readerIsNearBottom();
      reader.current.isFollowing = isNear;
      if (isNear) reader.current.followTop = window.scrollY;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
    };
  }, []);
  // Opening the chat: the newest message.
  useEffect(() => {
    if (isReady) toEnd(reader.current);
  }, [isReady]);
  // The owner sent something: show the start of the answer.
  const isStreaming = phase.kind === "streaming";
  useEffect(() => {
    if (isStreaming) toEnd(reader.current);
  }, [isStreaming]);
  // The reply or the history grew: follow it only when the reader was at the bottom.
  useEffect(() => {
    const { isFollowing, followTop } = reader.current;
    const view = { wasFollowing: isFollowing, scrollTop: window.scrollY, followTop };
    if (stillFollowing(view)) follow(reader.current);
  }, [phase, messageCount]);
}
