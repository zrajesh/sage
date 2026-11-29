/**
 * Renders one passage of extracted document text as plain paragraphs and headings. Document text
 * is untrusted: it is shown as text only, never as HTML or live links.
 */
const HEADING = /^(#{1,6})\s+(.+)$/;

export function PassageText({ text }: { text: string }) {
  const blocks = text.split(/\n\s*\n/).filter((block) => block.trim() !== "");
  return (
    <>
      {blocks.map((block, index) => {
        const match = HEADING.exec(block.trim());
        const [, hashes = "", heading] = match ?? [];
        if (heading !== undefined && !block.trim().includes("\n")) {
          return hashes.length <= 2 ? (
            <h2 key={index} className="mt-6 text-xl font-semibold first:mt-0">
              {heading}
            </h2>
          ) : (
            <h3 key={index} className="mt-4 text-lg font-semibold first:mt-0">
              {heading}
            </h3>
          );
        }
        return (
          <p key={index} className="mt-3 whitespace-pre-line break-words first:mt-0">
            {block.trim()}
          </p>
        );
      })}
    </>
  );
}
