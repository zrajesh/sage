/** The knowledge document list with its empty state (design 04, section 11); LoadView wraps it. */
import type { DocumentItem } from "@/contracts/knowledge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/surface";
import { DocumentRow } from "./document-row";

export function DocumentList(props: {
  items: readonly DocumentItem[];
  busyId: string | undefined;
  onRetry: (item: DocumentItem) => void;
  onDelete: (item: DocumentItem) => void;
  onUpload: () => void;
}) {
  const { items, busyId, onRetry, onDelete, onUpload } = props;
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
