import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ToastProvider } from "@/components/ui/toast";
import { MarkdownView } from "./markdown-view";

const html = (text: string) =>
  renderToStaticMarkup(
    <ToastProvider>
      <MarkdownView text={text} />
    </ToastProvider>,
  );

describe("code blocks in replies (design 02)", () => {
  it("shows the fence's language and a Copy button named after it", () => {
    const out = html("```ts\nconst a = 1;\n```");
    expect(out).toContain(">ts</span>");
    expect(out).toContain('aria-label="Copy ts code"');
    expect(out).toContain("<code>const a = 1;</code>");
  });

  it("labels a block without a language plainly and keeps hostile info strings out", () => {
    const out = html('```<img src=x onerror="alert(1)">\n<b>bold</b>\n```');
    expect(out).toContain(">Code</span>");
    expect(out).toContain('aria-label="Copy code"');
    expect(out).not.toContain("<img");
    expect(out).toContain("&lt;b&gt;bold&lt;/b&gt;");
  });
});
