"use client";
/**
 * Document view (design 04, section 12): reading column with the extracted text, headings outline
 * on wide screens, metadata sheet and delete. A citation link (#passage-<id>) scrolls to and marks
 * its passage (KB-6).
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { DocumentText, ReadingPassage } from "@/contracts/knowledge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Sheet } from "@/components/ui/dialog";
import { EmptyState, Skeleton } from "@/components/ui/surface";
import { useToast } from "@/components/ui/toast";
import { deleteDocument, fetchDocumentText } from "./api";
import { DocumentDetails } from "./document-details";
import { PassageText } from "./passage-text";

type Loaded = DocumentText | "missing" | undefined | "loading";

function useDocumentText(id: string): Loaded {
  const [loaded, setLoaded] = useState<Loaded>("loading");
  useEffect(() => {
    let isCurrent = true;
    void fetchDocumentText(id).then((result) => {
      if (isCurrent) setLoaded(result);
    });
    return () => {
      isCurrent = false;
    };
  }, [id]);
  return loaded;
}

const PASSAGE_HASH = "#passage-";

/**
 * The cited passage from the address fragment. Content arrives after navigation and client-side
 * navigation does not update :target, so the view tracks the fragment itself and scrolls to it.
 */
function useCitedPassage(isReady: boolean): string | undefined {
  const [cited, setCited] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (!isReady) return;
    const follow = () => {
      const { hash } = window.location;
      const chunkId = hash.startsWith(PASSAGE_HASH) ? hash.slice(PASSAGE_HASH.length) : undefined;
      setCited(chunkId);
      if (chunkId === undefined) return;
      const target = document.getElementById(`passage-${chunkId}`);
      target?.scrollIntoView({ block: "start" });
      target?.focus({ preventScroll: true });
    };
    follow();
    window.addEventListener("hashchange", follow);
    return () => {
      window.removeEventListener("hashchange", follow);
    };
  }, [isReady]);
  return cited;
}

function outlineOf(passages: readonly ReadingPassage[]) {
  const seen = new Set<string>();
  return passages.flatMap(({ chunkId, heading }) => {
    if (heading === null || seen.has(heading)) return [];
    seen.add(heading);
    return [{ chunkId, heading }];
  });
}

function Outline({ passages }: { passages: readonly ReadingPassage[] }) {
  const items = outlineOf(passages);
  if (items.length < 2) return null;
  return (
    <nav aria-label="Outline" className="sticky top-4 hidden w-56 shrink-0 self-start xl:block">
      <p className="mb-2 text-sm font-medium text-muted">On this page</p>
      <ul className="flex flex-col gap-1 text-sm">
        {items.map(({ chunkId, heading }) => (
          <li key={chunkId}>
            <a href={`#passage-${chunkId}`} className="text-muted hover:text-text hover:underline">
              {heading}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function Missing() {
  return (
    <EmptyState
      title="Document not found"
      description="It may have been deleted."
      action={
        <Link href="/knowledge" className="text-accent hover:underline">
          Back to knowledge
        </Link>
      }
    />
  );
}

function Reader({ text, cited }: { text: DocumentText; cited: string | undefined }) {
  const { passages } = text;
  return (
    <div className="flex gap-10">
      <article className="flex min-w-0 max-w-[680px] flex-1 flex-col gap-3 leading-relaxed">
        {passages.map(({ chunkId, text: body, page }) => (
          <section
            key={chunkId}
            id={`passage-${chunkId}`}
            tabIndex={-1}
            aria-label={page === null ? undefined : `Page ${page}`}
            data-cited={chunkId === cited ? "" : undefined}
            className="-mx-3 scroll-mt-4 rounded-md px-3 py-2 outline-none focus-visible:ring-2 focus-visible:ring-ring data-[cited]:bg-accent-soft data-[cited]:text-accent-soft-fg"
          >
            <PassageText text={body} />
          </section>
        ))}
      </article>
      <Outline passages={passages} />
    </div>
  );
}

function Header(props: { text: DocumentText; onDetails: () => void; onDelete: () => void }) {
  const { text, onDetails, onDelete } = props;
  const { title } = text.document;
  return (
    <header className="flex flex-col gap-3">
      <Link href="/knowledge" className="text-sm text-accent hover:underline">
        ← Knowledge
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="min-w-0 break-words text-2xl font-semibold">{title}</h1>
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" onClick={onDetails}>
            Details
          </Button>
          <Button size="sm" variant="destructive-ghost" onClick={onDelete}>
            Delete
          </Button>
        </div>
      </div>
    </header>
  );
}

export function DocumentView({ id }: { id: string }) {
  const router = useRouter();
  const toast = useToast();
  const loaded = useDocumentText(id);
  const [panel, setPanel] = useState<"details" | "delete" | undefined>(undefined);
  const cited = useCitedPassage(typeof loaded === "object");
  if (loaded === "loading") return <Skeleton className="h-40 w-full" />;
  if (loaded === "missing") return <Missing />;
  if (loaded === undefined) {
    return (
      <p role="alert" className="text-danger">
        Could not load this document.
      </p>
    );
  }
  const close = () => {
    setPanel(undefined);
  };
  const remove = async () => {
    close();
    if (await deleteDocument(id)) {
      router.push("/knowledge");
      return;
    }
    toast({ tone: "danger", title: "Could not delete the document" });
  };
  return (
    <div className="mx-auto flex w-full max-w-[1000px] flex-col gap-6">
      <Header
        text={loaded}
        onDetails={() => {
          setPanel("details");
        }}
        onDelete={() => {
          setPanel("delete");
        }}
      />
      <Reader text={loaded} cited={cited} />
      <Sheet open={panel === "details"} onClose={close} title="Details">
        <DocumentDetails text={loaded} />
      </Sheet>
      <ConfirmDialog
        open={panel === "delete"}
        title="Delete this document?"
        description="Its text, search index and stored original are removed for good."
        confirmLabel="Delete document"
        onClose={close}
        onConfirm={() => void remove()}
      />
    </div>
  );
}
