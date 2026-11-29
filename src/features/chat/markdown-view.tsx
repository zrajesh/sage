/** Renders the safe Markdown tree as React elements; no raw HTML is ever inserted. */
import type { ReactNode } from "react";
import { parseMarkdown, type Block, type Inline } from "./markdown";

/** Where citation n points, or undefined when the reply does not cite it (then [n] stays text). */
export type CiteHref = (number: number) => string | undefined;

function CitationMark({ number, href }: { number: number; href: string }) {
  return (
    <sup>
      <a
        href={href}
        aria-label={`Source ${number}`}
        className="rounded-sm px-0.5 text-accent hover:underline focus-visible:outline-2 focus-visible:outline-ring"
      >
        {number}
      </a>
    </sup>
  );
}

function InlineView({ part, cite }: { part: Inline; cite: CiteHref }): ReactNode {
  const { kind, text } = part;
  switch (kind) {
    case "citation": {
      const { number } = part;
      const href = cite(number);
      return href === undefined ? text : <CitationMark number={number} href={href} />;
    }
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

function Inlines({ parts, cite }: { parts: Inline[]; cite: CiteHref }) {
  return parts.map((part, index) => <InlineView key={index} part={part} cite={cite} />);
}

type Of<K extends Block["kind"]> = Extract<Block, { kind: K }>;

function ListView({ isOrdered, items, cite }: Of<"list"> & { cite: CiteHref }) {
  const Tag = isOrdered ? "ol" : "ul";
  return (
    <Tag className={`${isOrdered ? "list-decimal" : "list-disc"} pl-5`}>
      {items.map((item, index) => (
        <li key={index}>
          <Inlines parts={item} cite={cite} />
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

function TextView({ kind, inline, cite }: Of<"paragraph" | "heading"> & { cite: CiteHref }) {
  return (
    <p className={kind === "heading" ? "font-semibold" : "whitespace-pre-wrap"}>
      <Inlines parts={inline} cite={cite} />
    </p>
  );
}

function BlockView({ block, cite }: { block: Block; cite: CiteHref }) {
  switch (block.kind) {
    case "code":
      return <CodeView {...block} />;
    case "list":
      return <ListView {...block} cite={cite} />;
    case "heading":
    case "paragraph":
      return <TextView {...block} cite={cite} />;
  }
}

const NO_CITATIONS: CiteHref = () => undefined;

export function MarkdownView({ text, cite = NO_CITATIONS }: { text: string; cite?: CiteHref }) {
  return (
    <div className="flex flex-col gap-2">
      {parseMarkdown(text).map((block, index) => (
        <BlockView key={index} block={block} cite={cite} />
      ))}
    </div>
  );
}
