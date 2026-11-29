"use client";
/**
 * Knowledge search (design 04, section 11): passages with highlighted terms, document title and
 * location; each result opens the document at that passage (KB-6). Says plainly when nothing in
 * the knowledge base matches (KB-9). Older answers never replace a newer search.
 */
import Link from "next/link";
import { useRef, useState, type SyntheticEvent } from "react";
import type { Passage, SearchResponse } from "@/contracts/knowledge";
import { TextInput } from "@/components/ui/field";
import { ErrorBlock, Skeleton } from "@/components/ui/surface";
import type { LoadFailure } from "@/features/shell/load-result";
import { searchKnowledge } from "./api";
import { Highlighted } from "./highlight";

export type SearchState =
  | { kind: "idle" }
  | { kind: "loading"; query: string }
  | { kind: "failed"; query: string; failure: LoadFailure }
  | { kind: "done"; query: string; result: SearchResponse };

export function useKnowledgeSearch() {
  const [state, setState] = useState<SearchState>({ kind: "idle" });
  const latest = useRef(0);
  const run = async (raw: string, collectionId?: string) => {
    const query = raw.trim();
    latest.current += 1;
    const ticket = latest.current;
    if (query === "") {
      setState({ kind: "idle" });
      return;
    }
    setState({ kind: "loading", query });
    const result = await searchKnowledge(query, collectionId);
    if (ticket !== latest.current) return;
    if (result.kind === "failed") {
      setState({ kind: "failed", query, failure: result });
      return;
    }
    const { value } = result;
    setState({ kind: "done", query, result: value });
  };
  return { state, run };
}

export function locationOf(passage: Pick<Passage, "page" | "heading">): string {
  const { page, heading } = passage;
  return [page === null ? undefined : `Page ${page}`, heading ?? undefined]
    .filter((part) => part !== undefined)
    .join(" · ");
}

export function SearchForm(props: { onSearch: (query: string) => void }) {
  const { onSearch } = props;
  const [value, setValue] = useState("");
  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    onSearch(value);
  };
  return (
    <form role="search" onSubmit={submit}>
      <TextInput
        id="knowledge-search"
        type="search"
        aria-label="Search knowledge"
        placeholder="Search your documents"
        value={value}
        onChange={(event) => {
          const { value: next } = event.target;
          setValue(next);
          if (next === "") onSearch("");
        }}
      />
    </form>
  );
}

function ResultItem(props: { passage: Passage; terms: readonly string[] }) {
  const { passage, terms } = props;
  const { chunkId, documentId, title, snippet } = passage;
  const location = locationOf(passage);
  return (
    <li className="border-b border-border last:border-b-0">
      <Link
        href={`/knowledge/${documentId}#passage-${chunkId}`}
        className="block rounded-md px-2 py-3 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring"
      >
        <span className="block break-words font-medium">{title}</span>
        {location === "" ? null : (
          <span className="mt-0.5 block text-sm text-muted">{location}</span>
        )}
        <span className="mt-1 block break-words text-sm">
          <Highlighted text={snippet} terms={terms} />
        </span>
      </Link>
    </li>
  );
}

export function SearchResults(props: { state: SearchState; onRetry: (query: string) => void }) {
  const { state, onRetry } = props;
  switch (state.kind) {
    case "idle":
      return null;
    case "loading":
      return <Skeleton className="h-16 w-full" />;
    case "failed": {
      const { query, failure } = state;
      const { requestId } = failure;
      return (
        <ErrorBlock
          message="Search did not work."
          requestId={requestId}
          onRetry={() => {
            onRetry(query);
          }}
        />
      );
    }
    case "done": {
      const { query, result } = state;
      const { items, terms } = result;
      if (items.length === 0) {
        return (
          <p role="status" className="text-muted">
            Your documents don’t contain anything about “{query}”.
          </p>
        );
      }
      return (
        <section aria-label="Search results">
          <p role="status" className="mb-2 text-sm text-muted">
            {items.length === 1 ? "1 passage" : `${items.length} passages`}
          </p>
          <ul>
            {items.map((passage) => (
              <ResultItem key={passage.chunkId} passage={passage} terms={terms} />
            ))}
          </ul>
        </section>
      );
    }
    default: {
      const unreachable: never = state;
      return unreachable;
    }
  }
}
