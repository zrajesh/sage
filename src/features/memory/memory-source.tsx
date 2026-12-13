/** Where a memory came from (MEM-8): a plain label, the excerpt as quoted text, and a link to the chat. */
import Link from "next/link";
import type { MemorySource } from "@/contracts/memory";

export const SOURCE_LABELS: Record<MemorySource["kind"], string> = {
  conversation: "From a conversation",
  onboarding: "From your setup answers",
  owner_entry: "Added by you",
  correction: "Your correction",
  document: "From a document",
  event: "From your mail or calendar",
};

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" });
}

export function SourceExcerpt({ source }: { source: MemorySource }) {
  const { kind, excerpt, conversationId, createdAt } = source;
  return (
    <div className="flex flex-col gap-1 text-sm">
      <p className="text-muted">
        {SOURCE_LABELS[kind]} · {formatDate(createdAt)}
        {conversationId === null ? null : (
          <>
            {" · "}
            <Link
              className="inline-flex min-h-11 items-center text-accent underline sm:min-h-0"
              href={`/chat/${conversationId}`}
            >
              Open conversation
            </Link>
          </>
        )}
      </p>
      {excerpt === null ? null : (
        <blockquote className="whitespace-pre-wrap break-words border-l-2 border-border pl-3 text-muted">
          {excerpt}
        </blockquote>
      )}
    </div>
  );
}

export function SourceList({ sources }: { sources: MemorySource[] }) {
  return (
    <section aria-label="Sources" className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">Sources</h3>
      {sources.length === 0 ? (
        <p className="text-sm text-muted">Sage has no record of where this came from.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {sources.map((source) => (
            <li key={source.id}>
              <SourceExcerpt source={source} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
