import { describe, expect, it } from "vitest";
import { conversationMarkdown, markdownFileName } from "./export-markdown";

const message = (role: "user" | "assistant", content: string, citations = []) => ({
  id: "m",
  role,
  content,
  citations,
  tools: [],
  plan: null,
  usage: null,
  createdAt: "2026-12-20T10:00:00.000Z",
});

describe("conversationMarkdown", () => {
  it("writes the title and each turn under its speaker", () => {
    const text = conversationMarkdown({
      title: "Plan\nmy week",
      messages: [message("user", "Plan my week"), message("assistant", "  **Monday**: gym\n")],
    });
    expect(text).toBe("# Plan my week\n\n## You\n\nPlan my week\n\n## Sage\n\n**Monday**: gym\n");
  });

  it("lists the sources a reply cites", () => {
    const reply = {
      ...message("assistant", "Rent is due on the 1st [1]."),
      citations: [
        { number: 1, chunkId: "c", documentId: "d", title: "Lease", page: 2 },
        { number: 2, chunkId: "e", documentId: "f", title: "Notes", page: null },
      ],
    };
    expect(conversationMarkdown({ title: "Rent", messages: [reply] })).toContain(
      "Sources:\n1. Lease, page 2\n2. Notes",
    );
  });
});

describe("markdownFileName", () => {
  it("keeps letters and digits and never returns an empty name", () => {
    expect(markdownFileName("Trip to Zürich: 3 days!")).toBe("trip-to-zurich-3-days.md");
    expect(markdownFileName("../../etc/passwd")).toBe("etc-passwd.md");
    expect(markdownFileName("???")).toBe("chat.md");
    expect(markdownFileName("a".repeat(100))).toHaveLength(63);
  });
});
