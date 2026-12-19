"use client";
/** Conversation list (design 04, section 4): search, Active or Archived, new chat, rows. */
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { ConversationSummary } from "@/contracts/chat";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/controls";
import { TextInput } from "@/components/ui/field";
import { EmptyState, Skeleton } from "@/components/ui/surface";
import { useHydrated } from "@/features/shell/use-hydrated";
import { fetchConversations } from "./api";
import { plainText } from "./markdown";

const SEARCH_DELAY_MS = 250;

function Row({ item, isActive }: { item: ConversationSummary; isActive: boolean }) {
  const { id, title, preview, updatedAt } = item;
  // The short date follows the browser's language and time zone, so it appears once interactive.
  const isHydrated = useHydrated();
  return (
    <li>
      <Link
        href={`/chat/${id}`}
        aria-current={isActive ? "page" : undefined}
        className={`flex flex-col gap-0.5 rounded-md px-3 py-2 hover:bg-surface-2 ${isActive ? "bg-surface-2" : ""}`}
      >
        <span className="flex items-baseline justify-between gap-2">
          <span className="truncate font-medium">{title}</span>
          <time dateTime={updatedAt} className="shrink-0 text-xs text-muted">
            {isHydrated
              ? new Date(updatedAt).toLocaleDateString([], { month: "short", day: "numeric" })
              : ""}
          </time>
        </span>
        <span className="truncate text-sm text-muted">
          {preview === "" ? "No messages yet" : plainText(preview)}
        </span>
      </Link>
    </li>
  );
}

/** `initial` is the active list the page loaded on the server, when that read worked (ADR-146). */
type Props = {
  activeId: string | undefined;
  refreshKey: number;
  onNew: () => void;
  initial: ConversationSummary[] | undefined;
};

export function ConversationList({ activeId, refreshKey, onNew, initial }: Props) {
  const [search, setSearch] = useState("");
  const [view, setView] = useState<"active" | "archived">("active");
  const [items, setItems] = useState<ConversationSummary[] | undefined | "loading">(
    initial ?? "loading",
  );
  // The server's list answers the first load; later searches, tabs and refreshes fetch.
  const isServed = useRef(initial !== undefined);

  useEffect(() => {
    if (isServed.current) {
      isServed.current = false;
      return;
    }
    let isCurrent = true;
    const timer = setTimeout(
      () => {
        void fetchConversations({ search, isArchived: view === "archived" }).then((result) => {
          if (isCurrent) setItems(result);
        });
      },
      search === "" ? 0 : SEARCH_DELAY_MS,
    );
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [search, view, refreshKey]);

  return (
    <section aria-label="Conversations" className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold">Chats</h1>
        <Button variant="primary" size="sm" onClick={onNew}>
          New chat
        </Button>
      </div>
      <TextInput
        id="chat-search"
        type="search"
        aria-label="Search chats"
        placeholder="Search chats"
        value={search}
        onChange={(event) => {
          setSearch(event.target.value);
        }}
      />
      <SegmentedControl
        label="Show"
        value={view}
        onChange={setView}
        options={[
          { value: "active", label: "Active" },
          { value: "archived", label: "Archived" },
        ]}
      />
      {items === "loading" ? (
        <Skeleton className="h-16 w-full" />
      ) : items === undefined ? (
        <p role="alert" className="text-sm text-danger">
          Could not load chats.
        </p>
      ) : items.length === 0 ? (
        <EmptyState
          title={search === "" ? "No conversations yet" : "No matches"}
          description={search === "" ? "Start a chat to see it here." : "Try a different search."}
        />
      ) : (
        <ul className="flex flex-col gap-1">
          {items.map((item) => (
            <Row key={item.id} item={item} isActive={item.id === activeId} />
          ))}
        </ul>
      )}
    </section>
  );
}
