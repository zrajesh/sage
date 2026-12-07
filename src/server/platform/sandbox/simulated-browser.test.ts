import { describe, expect, it } from "vitest";
import { createSimulatedBrowser, formProblem, matchesExpected } from "./simulated-browser";

const DOCS = ["docs.example"];
const FEEDBACK_FORM = {
  action: "https://docs.example/feedback/send",
  method: "post" as const,
  fixedValues: { form_version: "3" },
};

describe("simulated browser", () => {
  it("opens a page on the allowed list", async () => {
    const result = await createSimulatedBrowser().open({
      url: "https://docs.example/handbook",
      allowedHosts: DOCS,
    });
    expect(result).toMatchObject({ status: "ok", page: { title: "Team handbook" } });
  });

  it("refuses hosts off the list, address literals and private networks", async () => {
    const browser = createSimulatedBrowser();
    const open = (url: string, allowedHosts = DOCS) => browser.open({ url, allowedHosts });
    expect(await open("https://notes.example.test/weekly-review")).toEqual({
      status: "refused",
      message: "That site is not on your allowed list.",
    });
    expect(await open("https://93.184.215.14/handbook")).toMatchObject({ status: "refused" });
    expect(await open("http://docs.example/handbook")).toMatchObject({ status: "refused" });
    expect(await open("https://internal.example/admin", ["internal.example"])).toMatchObject({
      status: "refused",
    });
  });

  it("checks every redirect against the list", async () => {
    const browser = createSimulatedBrowser();
    const url = "https://docs.example/redirect-notes";
    expect(await browser.open({ url, allowedHosts: DOCS })).toMatchObject({ status: "refused" });
    const both = [...DOCS, "notes.example.test"];
    expect(await browser.open({ url, allowedHosts: both })).toMatchObject({
      status: "ok",
      page: { url: "https://notes.example.test/weekly-review" },
    });
  });
});

describe("simulated browser forms", () => {
  it("submits a form with the page's hidden values and records it", async () => {
    const browser = createSimulatedBrowser();
    const fields = { name: "Sam", topic: "Docs", message: "Synthetic note" };
    const result = await browser.submitForm({
      ...{ url: "https://docs.example/feedback", allowedHosts: DOCS },
      ...{ formIndex: 0, expected: FEEDBACK_FORM, fields },
    });
    expect(result).toMatchObject({ status: "ok", page: { title: "Thank you" } });
    expect(browser.submissions()).toEqual([
      {
        action: "https://docs.example/feedback/send",
        method: "post",
        fields: { form_version: "3", ...fields },
      },
    ]);
  });

  it("refuses values that do not fit the form, and password forms", async () => {
    const browser = createSimulatedBrowser();
    const submit = (url: string, fields: Record<string, string>, formIndex = 0) =>
      browser.submitForm({ url, allowedHosts: DOCS, formIndex, expected: FEEDBACK_FORM, fields });
    const feedback = "https://docs.example/feedback";
    const base = { name: "Sam", message: "Hi" };
    expect(await submit(feedback, { ...base, form_version: "9" })).toMatchObject({
      status: "invalid_form",
    });
    expect(await submit(feedback, { ...base, topic: "Billing" })).toMatchObject({
      status: "invalid_form",
    });
    expect(await submit(feedback, { name: "Sam" })).toEqual({
      status: "invalid_form",
      message: '"message" is required.',
    });
    expect(await submit(feedback, base, 3)).toMatchObject({ status: "invalid_form" });
    const signIn = await browser.submitForm({
      ...{ url: "https://docs.example/sign-in", allowedHosts: DOCS, formIndex: 0 },
      expected: { action: "https://docs.example/sign-in", method: "post", fixedValues: {} },
      fields: { user: "sam" },
    });
    expect(signIn).toMatchObject({ status: "invalid_form" });
    expect(browser.submissions()).toEqual([]);
  });

  it("sends nothing when the page's form is not the one approved", async () => {
    const browser = createSimulatedBrowser();
    const fields = { name: "Sam", message: "Hi" };
    const changes = [
      { ...FEEDBACK_FORM, fixedValues: { form_version: "2" } },
      { ...FEEDBACK_FORM, fixedValues: {} },
      { ...FEEDBACK_FORM, fixedValues: { form_version: "3", extra: "1" } },
      { ...FEEDBACK_FORM, method: "get" as const },
      { ...FEEDBACK_FORM, action: "https://docs.example/feedback/other" },
    ];
    for (const expected of changes) {
      const result = await browser.submitForm({
        ...{ url: "https://docs.example/feedback", allowedHosts: DOCS, formIndex: 0 },
        ...{ expected, fields },
      });
      expect(result).toMatchObject({ status: "invalid_form" });
    }
    expect(browser.submissions()).toEqual([]);
  });

  it("does nothing once cancelled", async () => {
    const controller = new AbortController();
    controller.abort();
    const result = await createSimulatedBrowser().open({
      ...{ url: "https://docs.example/handbook", allowedHosts: DOCS },
      signal: controller.signal,
    });
    expect(result.status).toBe("unavailable");
  });
});

const ELSEWHERE = ["https://notes.example.test/collect", "https://93.184.215.14/collect"];

describe("form actions", () => {
  it("never sends a form to a host off the list or to an address literal, by POST or GET", async () => {
    const browser = createSimulatedBrowser();
    for (const formIndex of [0, 1, 2, 3]) {
      const result = await browser.submitForm({
        ...{ url: "https://docs.example/elsewhere-forms", allowedHosts: DOCS },
        ...{ formIndex, fields: { q: "data" } },
        expected: {
          action: ELSEWHERE[formIndex % 2] ?? "",
          method: formIndex < 2 ? "post" : "get",
          fixedValues: {},
        },
      });
      expect(result).toEqual({
        status: "refused",
        message: "That site is not on your allowed list.",
      });
    }
    expect(browser.submissions()).toEqual([]);
  });

  it("reports a required field named like an object property as missing instead of throwing", () => {
    const form = {
      ...{ index: 0, action: "https://docs.example/x", method: "post" as const },
      fields: [{ name: "constructor", type: "text", label: "", isRequired: true }],
      fixedValues: {},
      isBlocked: false,
    };
    expect(formProblem(form, {})).toBe('"constructor" is required.');
    expect(matchesExpected(form, { ...form, fixedValues: { toString: "x" } })).toBe(false);
  });
});
