/** The knowledge document list with its loading, failed and empty states (design 04, section 11). */
import type { DocumentItem } from "@/contracts/knowledge";
import { Button } from "@/components/ui/button";
import { EmptyState, Skeleton } from "@/components/ui/surface";
import { DocumentRow } from "./document-row";

export type Items = DocumentItem[] | undefined | "loading";

export function DocumentList(props: {
  items: Items;
  busyId: string | undefined;
  onRetry: (item: DocumentItem) => void;
  onDelete: (item: DocumentItem) => void;
  onUpload: () => void;
}) {
  const { items, busyId, onRetry, onDelete, onUpload } = props;
  if (items === "loading") return <Skeleton className="h-16 w-full" />;
  if (items === undefined) {
    return (
      <p role="alert" className="text-danger">
        Could not load your documents.
      </p>
    );
  }
  if (items.length === 0) {
    return (
      <EmptyState
        title="No documents yet"
        description="Upload notes, PDFs or web pages and Sage can answer from them."
        action={
          <Button variant="primary" onClick={onUpload}>
            Upload
          </Button>
        }
      />
    );
  }
  return (
    <ul aria-label="Documents">
      {items.map((item) => (
        <DocumentRow
          key={item.id}
          item={item}
          isBusy={busyId === item.id}
          onRetry={onRetry}
          onDelete={onDelete}
        />
      ))}
    </ul>
  );
}
