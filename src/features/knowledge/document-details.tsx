/** Metadata of a document (design 04, section 12): source, version, file, embedding model, added. */
import type { DocumentText } from "@/contracts/knowledge";

const DATE = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function DocumentDetails({ text }: { text: DocumentText }) {
  const { document, fileName, pageCount, embeddingModel, passages } = text;
  const { source, sourceUrl, version, createdAt, updatedAt } = document;
  const rows: [string, string][] = [
    ["Source", source === "url" ? (sourceUrl ?? "Web page") : "Uploaded file"],
    ["File", fileName],
    ["Version", String(version)],
    ["Pages", pageCount === null ? "–" : String(pageCount)],
    ["Passages", String(passages.length)],
    ["Search model", embeddingModel ?? "Not indexed"],
    ["Added", DATE.format(new Date(createdAt))],
    ["Updated", DATE.format(new Date(updatedAt))],
  ];
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted">{label}</dt>
          <dd className="min-w-0 break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
