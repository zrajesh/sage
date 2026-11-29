/** Marks query words inside a passage snippet. Text stays text: nothing is parsed as markup. */
import type { ReactNode } from "react";

const escape = (term: string) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function Highlighted(props: { text: string; terms: readonly string[] }) {
  const { text, terms } = props;
  if (terms.length === 0) return <>{text}</>;
  const pattern = new RegExp(`(${terms.map(escape).join("|")})`, "giu");
  const parts: ReactNode[] = text.split(pattern).map((part, index) =>
    index % 2 === 1 ? (
      <mark key={index} className="rounded-sm bg-accent-soft px-0.5 text-accent-soft-fg">
        {part}
      </mark>
    ) : (
      part
    ),
  );
  return <>{parts}</>;
}
