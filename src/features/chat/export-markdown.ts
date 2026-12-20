/**
 * Export as Markdown (design 04 section 5). Responsibility: turn a loaded chat into one Markdown
 * document (title, then each turn under "You" or "Sage", with the sources a reply cites) and a
 * safe file name. Public: conversationMarkdown, markdownFileName.
 */
import type { ConversationDetail } from "@/contracts/chat";

const SPEAKER = { user: "You", assistant: "Sage" } as const;
const MAX_FILE_NAME = 60;

/** One line of text for a heading or list item: no line breaks, no leading Markdown heading. */
function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function conversationMarkdown(detail: Pick<ConversationDetail, "title" | "messages">) {
  const { title, messages } = detail;
  const parts = [`# ${oneLine(title)}`];
  for (const { role, content, citations } of messages) {
    parts.push(`## ${SPEAKER[role]}`, content.trim());
    if (citations.length > 0) {
      const sources = citations.map(({ number, title: source, page }) =>
        page === null
          ? `${number}. ${oneLine(source)}`
          : `${number}. ${oneLine(source)}, page ${page}`,
      );
      parts.push(["Sources:", ...sources].join("\n"));
    }
  }
  return `${parts.join("\n\n")}\n`;
}

/** The chat's title as a file name: letters, digits and dashes only, never empty. */
export function markdownFileName(title: string): string {
  const base = title
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_FILE_NAME)
    .replace(/-+$/g, "");
  return `${base === "" ? "chat" : base}.md`;
}
