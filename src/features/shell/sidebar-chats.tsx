"use client";
/**
 * The sidebar's Pinned and Recent chats (design 03 section 2, ADR-181). Responsibility: show up to
 * 5 pinned chats and the 8 newest other active chats, with a "View all" link to the chat list.
 * It loads again on navigation and when the chats change, and only while the expanded sidebar
 * shows (not in the rail, not on phones). A failed load hides the lists: they are shortcuts, and
 * the chat list itself shows the error.
 * Public: SidebarChats (loaded on demand by the sidebar, so it stays out of the first load).
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import * as z from "zod/mini";
import { CHATS_CHANGED_EVENT } from "./chats-changed";
import { loadJson } from "./load-result";
import { loadedValue, useLoad } from "./use-load";

/** Pinned chats come apart from `items` on the first page without a search (ADR-173). */
const RECENT_PATH = "/api/v1/conversations?limit=8&archived=false&search=";

const chatSchema = z.object({ id: z.uuid(), title: z.string() });
const sidebarChatsSchema = z.object({
  items: z.array(chatSchema),
  pinned: z.array(chatSchema),
});

type SidebarChat = z.infer<typeof chatSchema>;

/** Module level, so the loader is one stable reference (useLoad reloads on a new one). */
const loadChats = () => loadJson(RECENT_PATH, sidebarChatsSchema);

function ChatGroup({ label, chats }: { label: string; chats: SidebarChat[] }) {
  const pathname = usePathname();
  if (chats.length === 0) return null;
  return (
    <div className="flex flex-col gap-0.5">
      <p aria-hidden="true" className="px-2 pb-1 text-xs font-medium text-muted">
        {label}
      </p>
      {/* Named apart from the chat screen's own Pinned list, which shows beside it. */}
      <ul aria-label={`${label} chats`} className="flex flex-col gap-0.5">
        {chats.map(({ id, title }) => {
          const href = `/chat/${id}`;
          const active = pathname === href;
          return (
            <li key={id}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={`flex h-8 items-center rounded-md px-2 text-sm coarse:h-tap focus-ring ${
                  active
                    ? "bg-accent-soft font-medium text-accent-soft-fg"
                    : "text-text hover:bg-surface-2"
                }`}
              >
                <span className="truncate">{title.trim() === "" ? "New chat" : title}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function SidebarChats() {
  const pathname = usePathname();
  const { view, reload } = useLoad(loadChats);
  useEffect(() => {
    const onChange = () => void reload();
    window.addEventListener(CHATS_CHANGED_EVENT, onChange);
    return () => {
      window.removeEventListener(CHATS_CHANGED_EVENT, onChange);
    };
  }, [reload]);
  // A new chat opens at its own address; the first navigation is the initial load itself.
  const shownPath = useRef(pathname);
  useEffect(() => {
    if (shownPath.current === pathname) return;
    shownPath.current = pathname;
    void reload();
  }, [pathname, reload]);
  const chats = loadedValue(view);
  if (chats === undefined) return null;
  const { pinned, items } = chats;
  return (
    <nav aria-label="Chats" className="flex flex-col gap-3">
      <ChatGroup label="Pinned" chats={pinned} />
      <ChatGroup label="Recent" chats={items} />
      {items.length > 0 || pinned.length > 0 ? (
        <Link
          href="/chat"
          className="flex h-8 items-center rounded-md px-2 text-sm text-muted hover:bg-surface-2 coarse:h-tap focus-ring"
        >
          View all chats
        </Link>
      ) : null}
    </nav>
  );
}
