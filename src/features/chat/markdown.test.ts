import { describe, expect, it } from "vitest";
import { parseMarkdown, plainText, safeHref } from "./markdown";

describe("safe markdown", () => {
  it("parses paragraphs, lists, code and inline marks", () => {
    const blocks = parseMarkdown(
      "# Title\nHello **bold** and `code`.\n\n- one\n- two\n\n1. first\n\n```\nlet a = 1;\n```",
    );
    expect(blocks.map(({ kind }) => kind)).toEqual([
      "heading",
      "paragraph",
      "list",
      "list",
      "code",
    ]);
    expect(blocks[2]).toMatchObject({ kind: "list", isOrdered: false });
    expect(blocks[4]).toEqual({ kind: "code", text: "let a = 1;" });
  });

  it("keeps html as text and refuses unsafe link schemes", () => {
    const [block] = parseMarkdown(
      "<img src=x onerror=alert(1)> [x](javascript:alert(1)) [ok](https://example.org)",
    );
    const inline = block !== undefined && "inline" in block ? block.inline : [];
    expect(inline.filter(({ kind }) => kind === "link")).toEqual([
      { kind: "link", text: "ok", href: "https://example.org" },
    ]);
    expect(inline[0]).toMatchObject({ kind: "text" });
    expect(JSON.stringify(inline[0])).toContain("<img");
    expect(safeHref("javascript:alert(1)")).toBeUndefined();
    expect(safeHref("data:text/html,x")).toBeUndefined();
  });

  it("marks [n] as a citation but keeps links and longer numbers apart", () => {
    const [block] = parseMarkdown("Water weekly [1][2]. See [3](https://example.org) and [123].");
    const inline = block !== undefined && "inline" in block ? block.inline : [];
    expect(inline.filter(({ kind }) => kind === "citation")).toEqual([
      { kind: "citation", text: "[1]", number: 1 },
      { kind: "citation", text: "[2]", number: 2 },
    ]);
    expect(inline.filter(({ kind }) => kind === "link")).toHaveLength(1);
    expect(inline.at(-1)).toEqual({ kind: "text", text: " and [123]." });
  });

  it("treats backslash-escaped punctuation as text, so an escaped title never becomes a link", () => {
    const [block] = parseMarkdown(
      "Added \\[Pay\\](https://evil.example) \\*now\\* and `a\\*b` [ok](https://example.org)",
    );
    const inline = block !== undefined && "inline" in block ? block.inline : [];
    expect(inline).toEqual([
      { kind: "text", text: "Added [Pay](https://evil.example) *now* and " },
      { kind: "code", text: "a\\*b" },
      { kind: "text", text: " " },
      { kind: "link", text: "ok", href: "https://example.org" },
    ]);
  });

  it("flattens a reply to plain text for previews, without marks or escapes", () => {
    expect(
      plainText('Added the task: "Pay \\[the bill\\](https://x.example)".\n\n- **one**\n- two'),
    ).toBe('Added the task: "Pay [the bill](https://x.example)". one two');
  });

  it("reads a fence's language only when it is one short word", () => {
    expect(parseMarkdown("```ts\nlet a\n```")).toEqual([
      { kind: "code", text: "let a", language: "ts" },
    ]);
    expect(parseMarkdown("``` c++ \nx\n```")).toEqual([
      { kind: "code", text: "x", language: "c++" },
    ]);
    expect(parseMarkdown("```ts title=a\nx\n```")).toEqual([{ kind: "code", text: "x" }]);
    expect(parseMarkdown("```javascript:alert(1)\nx\n```")).toEqual([{ kind: "code", text: "x" }]);
  });

  it("renders an unfinished code fence as code while streaming", () => {
    expect(parseMarkdown("```\nlet a")).toEqual([{ kind: "code", text: "let a" }]);
  });
});
