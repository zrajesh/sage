"use client";
/** Conversation list (design 04, section 4): search, Active or Archived, new chat, paged rows. */
import { useCallback, useEffect, useRef, useState } from "react";
import type { ConversationSummary } from "@/contracts/chat";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/controls";
import { TextInput } from "@/components/ui/field";
import { EmptyState, ErrorBlock } from "@/components/ui/surface";
import type { LoadResult } from "@/features/shell/load-result";
import { LoadView } from "@/features/shell/load-view";
import { usePagedLoad } from "@/features/shell/use-paged-load";
import { fetchConversationPage, type ConversationPage } from "./api";
import { ConversationRow, type RowEvents } from "./conversation-row";

const SEARCH_DELAY_MS = 250;

/** `initial` is the first page of active chats the page loaded on the server (ADR-146). */
type Props = {
  activeId: string | undefined;
  refreshKey: number;
  onNew: () => void;
  initial: ConversationPage | undefined;
  events: RowEvents;
};

type ListProps = {
  loadPage: (cursor: string | null) => Promise<LoadResult<ConversationPage>>;
  delayMs: number;
  initial: ConversationPage | undefined;
  refreshKey: number;
  activeId: string | undefined;
  isSearching: boolean;
  events: RowEvents;
};

/** The rows with Load more; a failed refresh keeps the rows under a warning (design 05). */
function Rows(props: ListProps) {
  const { loadPage, delayMs, initial, refreshKey, activeId, isSearching, events } = props;
  const { view, reload, more, moreFailure, isLoadingMore } = usePagedLoad<
    ConversationSummary,
    ConversationPage
  >(loadPage, initial, delayMs);
  // A reply, rename or new chat asks for a fresh first page; the first key is already shown.
  const shownKey = useRef(refreshKey);
  useEffect(() => {
    if (shownKey.current === refreshKey) return;
    shownKey.current = refreshKey;
    void reload();
  }, [refreshKey, reload]);
  return (
    <LoadView view={view} what="chats" onRetry={() => void reload()}>
      {({ items, nextCursor, pinned }) =>
        items.length === 0 && pinned.length === 0 ? (
          <EmptyState
            title={isSearching ? "No matches" : "No conversations yet"}
            description={isSearching ? "Try a different search." : "Start a chat to see it here."}
          />
        ) : (
          <>
            {pinned.length === 0 ? null : (
              <>
                <h2 id="pinned-chats" className="px-3 text-xs font-medium text-muted">
                  Pinned
                </h2>
                <ul aria-labelledby="pinned-chats" className="flex flex-col gap-1">
                  {pinned.map((item) => (
                    <ConversationRow
                      key={item.id}
                      item={item}
                      isActive={item.id === activeId}
                      events={events}
                    />
                  ))}
                </ul>
                {items.length === 0 ? null : (
                  <h2 id="recent-chats" className="px-3 text-xs font-medium text-muted">
                    Recent
                  </h2>
                )}
              </>
            )}
            <ul
              aria-labelledby={pinned.length === 0 ? undefined : "recent-chats"}
              className="flex flex-col gap-1"
            >
              {items.map((item) => (
                <ConversationRow
                  key={item.id}
                  item={item}
                  isActive={item.id === activeId}
                  events={events}
                />
              ))}
            </ul>
            {moreFailure !== null && nextCursor !== null ? (
              <ErrorBlock
                message="Could not load more chats."
                requestId={moreFailure.requestId}
                onRetry={() => void more(nextCursor)}
              />
            ) : null}
            {nextCursor === null ? null : (
              <Button
                variant="secondary"
                loading={isLoadingMore}
                onClick={() => void more(nextCursor)}
              >
                Load more
              </Button>
            )}
          </>
        )
      }
    </LoadView>
  );
}

export function ConversationList({ activeId, refreshKey, onNew, initial, events }: Props) {
  const [search, setSearch] = useState("");
  const [view, setView] = useState<"active" | "archived">("active");
  const isArchived = view === "archived";
  const loadPage = useCallback(
    async (cursor: string | null) => await fetchConversationPage({ search, isArchived, cursor }),
    [search, isArchived],
  );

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
      <Rows
        loadPage={loadPage}
        delayMs={search === "" ? 0 : SEARCH_DELAY_MS}
        initial={initial}
        refreshKey={refreshKey}
        activeId={activeId}
        isSearching={search !== ""}
        events={events}
      />
    </section>
  );
}
