/** Renders the safe Markdown tree as React elements; no raw HTML is ever inserted. */
import type { ReactNode } from "react";
import { parseMarkdown, type Block, type Inline } from "./markdown";

function InlineView({ part }: { part: Inline }): ReactNode {
  const { kind, text } = part;
  switch (kind) {
    case "code":
      return <code className="rounded bg-surface-2 px-1 font-mono text-[0.9em]">{text}</code>;
    case "bold":
      return <strong>{text}</strong>;
    case "italic":
      return <em>{text}</em>;
    case "link":
      return (
        <a
          className="text-accent underline"
          href={part.href}
          rel="noreferrer noopener"
          target="_blank"
        >
          {text}
        </a>
      );
    case "text":
      return text;
  }
}

function Inlines({ parts }: { parts: Inline[] }) {
  return parts.map((part, index) => <InlineView key={index} part={part} />);
}

type Of<K extends Block["kind"]> = Extract<Block, { kind: K }>;

function ListView({ isOrdered, items }: Of<"list">) {
  const Tag = isOrdered ? "ol" : "ul";
  return (
    <Tag className={`${isOrdered ? "list-decimal" : "list-disc"} pl-5`}>
      {items.map((item, index) => (
        <li key={index}>
          <Inlines parts={item} />
        </li>
      ))}
    </Tag>
  );
}

function CodeView({ text }: Of<"code">) {
  return (
    <pre className="overflow-x-auto rounded-md bg-surface-2 p-3 font-mono text-sm">
      <code>{text}</code>
    </pre>
  );
}

function TextView({ kind, inline }: Of<"paragraph" | "heading">) {
  return (
    <p className={kind === "heading" ? "font-semibold" : "whitespace-pre-wrap"}>
      <Inlines parts={inline} />
    </p>
  );
}

function BlockView({ block }: { block: Block }) {
  switch (block.kind) {
    case "code":
      return <CodeView {...block} />;
    case "list":
      return <ListView {...block} />;
    case "heading":
    case "paragraph":
      return <TextView {...block} />;
  }
}

export function MarkdownView({ text }: { text: string }) {
  return (
    <div className="flex flex-col gap-2">
      {parseMarkdown(text).map((block, index) => (
        <BlockView key={index} block={block} />
      ))}
    </div>
  );
}
