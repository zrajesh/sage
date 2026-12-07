import { describe, expect, it } from "vitest";
import { BROWSER_LIMITS } from "./browser-types";
import { readPage } from "./page-reader";

const URL_BASE = "https://docs.example/start";

describe("readPage", () => {
  it("reads the title, text and absolute links, and skips scripts and styles", () => {
    const html = `<html><head><title>A &amp; B</title><style>p{}</style></head><body>
<h1>Heading</h1><p>First <b>bold</b> line.</p><script>alert("x")</script>
<a href="/next">Next page</a> <a href="javascript:alert(1)">bad</a> <a href="mailto:a@example.test">m</a></body></html>`;
    const { title, text, links } = readPage(html, URL_BASE);
    expect(title).toBe("A & B");
    expect(text).toContain("Heading\nFirst bold line.");
    expect(text).not.toContain("alert");
    expect(links).toEqual([{ text: "Next page", url: "https://docs.example/next" }]);
  });

  it("lists forms with labelled fields, keeps hidden values apart and blocks password forms", () => {
    const html = `<form action="/send" method="POST"><label for="n">Name</label>
<input id="n" name="name" required><select name="topic"><option>Docs</option><option value="x">Other</option></select>
<textarea name="body" placeholder="Your message"></textarea><input type="hidden" name="v" value="3">
<button type="submit">Send</button></form><form><input type="password" name="p"></form>`;
    const { forms } = readPage(html, URL_BASE);
    const [first, second] = forms;
    expect(first).toEqual({
      index: 0,
      action: "https://docs.example/send",
      method: "post",
      isBlocked: false,
      fixedValues: { v: "3" },
      fields: [
        { name: "name", type: "text", label: "Name", isRequired: true },
        { name: "topic", type: "select", label: "", isRequired: false, options: ["Docs", "x"] },
        { name: "body", type: "textarea", label: "Your message", isRequired: false },
      ],
    });
    expect(second).toMatchObject({ index: 1, method: "get", isBlocked: true, fields: [] });
  });

  it("keeps read-only values fixed, skips comments and blocks forms with too much fixed data", () => {
    const html = `<!-- <form action="/fake"><input name="x"></form> -->
<form action="/a"><input name="ref" value="R-7" readonly><input type="checkbox" name="c" readonly>
<input type="hidden" name="__proto__" value="p"></form>
<form>${Array.from({ length: 21 }, (_, i) => `<input type="hidden" name="k${i}" value="v">`).join(
      "",
    )}</form>
<form><input type="hidden" name="long" value="${"x".repeat(2_001)}"></form>`;
    const { forms } = readPage(html, URL_BASE);
    const [first, second, third] = forms;
    expect(forms).toHaveLength(3);
    if (first === undefined) throw new Error("missing form");
    const { action, fields, fixedValues } = first;
    expect(action).toBe("https://docs.example/a");
    expect(fields.map(({ name }) => name)).toEqual(["c"]);
    expect(Object.entries(fixedValues)).toEqual([
      ["ref", "R-7"],
      ["__proto__", "p"],
    ]);
    expect(Object.getPrototypeOf(fixedValues)).toBe(Object.prototype);
    expect(second?.isBlocked).toBe(true);
    expect(third).toMatchObject({ isBlocked: true, fixedValues: {} });
  });
});

describe("page reader edge cases", () => {
  it("reads a quoted > inside an attribute as part of the value", () => {
    const html = `<a href="/x" title="a > b">Link</a><input value='1>2'><p>After</p>`;
    const { links, text } = readPage(html, URL_BASE);
    expect(links).toEqual([{ text: "Link", url: "https://docs.example/x" }]);
    expect(text).toBe("Link\nAfter");
  });

  it("caps the text, links and forms", () => {
    const links = Array.from({ length: 80 }, (_, i) => `<a href="/l${i}">l</a>`).join("");
    const forms = "<form></form>".repeat(9);
    const { maxTextChars, maxLinks, maxForms } = BROWSER_LIMITS;
    const page = readPage(`${"word ".repeat(10_000)}${links}${forms}`, URL_BASE);
    const { isTruncated, text, links: read, forms: readForms } = page;
    expect(isTruncated).toBe(true);
    expect(text.length).toBe(maxTextChars);
    expect(read).toHaveLength(maxLinks);
    expect(readForms).toHaveLength(maxForms);
  });

  it("reads hostile input in linear time", () => {
    const started = performance.now();
    readPage("<a".repeat(200_000), URL_BASE);
    readPage("<script>".repeat(100_000), URL_BASE);
    readPage(`${"<a b=1 ".repeat(50_000)}>`, URL_BASE);
    readPage("<a>".repeat(100_000), URL_BASE);
    readPage("<select><option>".repeat(50_000), URL_BASE);
    readPage("<form><textarea>".repeat(50_000), URL_BASE);
    expect(performance.now() - started).toBeLessThan(2_000);
  });
});

describe("page reader pre-filled values", () => {
  it("shows the page's own values: text, text area, selected option and checked boxes", () => {
    const html = `<form><input name="city" value="Synthville"><input name="empty" value="">
<textarea name="note">
Line &amp; <b>not markup</b></textarea>
<select name="size"><option value="s">S</option><option value="m" selected>M</option></select>
<select name="colour"><option>Red</option><option selected> Blue </option></select>
<input type="checkbox" name="news" checked><input type="checkbox" name="terms" value="yes">
<input type="radio" name="plan" value="a"><input type="radio" name="plan" value="b" checked>
<input name="long" value="${"x".repeat(2_001)}"></form>`;
    const [form] = readPage(html, URL_BASE).forms;
    if (form === undefined) throw new Error("missing form");
    const { fields, isBlocked } = form;
    const values = fields.map(({ name, value, isChecked }) => ({ name, value, isChecked }));
    expect(values).toEqual([
      { name: "city", value: "Synthville", isChecked: undefined },
      { name: "empty", value: undefined, isChecked: undefined },
      { name: "note", value: "Line & <b>not markup</b>", isChecked: undefined },
      { name: "size", value: "m", isChecked: undefined },
      { name: "colour", value: "Blue", isChecked: undefined },
      { name: "news", value: "on", isChecked: true },
      { name: "terms", value: "yes", isChecked: false },
      { name: "plan", value: "a", isChecked: false },
      { name: "plan", value: "b", isChecked: true },
      { name: "long", value: undefined, isChecked: undefined },
    ]);
    expect(isBlocked).toBe(false);
  });

  it("ignores a form opened inside another, as browsers do", () => {
    const html = `<form action="/outer"><input name="a"><form action="/inner"><input name="b">
</form><input name="c"></form>`;
    const { forms } = readPage(html, URL_BASE);
    expect(forms).toHaveLength(1);
    expect(forms[0]?.action).toBe("https://docs.example/outer");
    expect(forms[0]?.fields.map(({ name }) => name)).toEqual(["a", "b"]);
  });

  it("reads a text area's content as its value, not as page text or tags", () => {
    const html = `<p>Before</p><form><textarea name="t"><a href="/x">no link</a></textarea></form>`;
    const { links, text, forms } = readPage(html, URL_BASE);
    expect(links).toEqual([]);
    expect(text).toBe("Before");
    expect(forms[0]?.fields[0]?.value).toBe('<a href="/x">no link</a>');
  });
});
