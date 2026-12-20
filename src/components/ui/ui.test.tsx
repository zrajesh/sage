import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ApprovalCard } from "./approval-card";
import { StatusPill } from "./badge";
import { Button } from "./button";
import { Switch, Tabs } from "./controls";
import { Field, Select, TextInput } from "./field";
import { QuotaMeter, quotaTone } from "./progress";
import { SourceChip } from "./source-chip";
import { toastLifetimeMs } from "./toast";

const noop = () => undefined;

describe("Button", () => {
  it("defaults to type button so it never submits a form by accident", () => {
    expect(renderToStaticMarkup(<Button>Save changes</Button>)).toContain('type="button"');
  });
  it("loading is busy, disabled and keeps its label", () => {
    const html = renderToStaticMarkup(<Button loading>Save changes</Button>);
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("disabled");
    expect(html).toContain("Save changes");
  });
});

describe("Select", () => {
  it("renders every option with the chosen one selected and a decorative chevron", () => {
    const html = renderToStaticMarkup(
      <Select
        id="pick"
        aria-label="Trust"
        value="b"
        options={[
          { value: "a", label: "First" },
          { value: "b", label: "Second" },
        ]}
        onChange={() => undefined}
      />,
    );
    expect(html).toContain('aria-label="Trust"');
    expect(html).toMatch(/<option value="b" selected="">Second<\/option>/);
    expect(html).toContain('aria-hidden="true"');
  });
});

describe("Field", () => {
  it("links the label to the control and shows the error instead of help", () => {
    const html = renderToStaticMarkup(
      <Field id="title" label="Title" help="Shown in lists." error="Required.">
        <TextInput id="title" invalid />
      </Field>,
    );
    expect(html).toContain('for="title"');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain("Required.");
    expect(html).not.toContain("Shown in lists.");
  });
  it("marks optional fields", () => {
    const html = renderToStaticMarkup(
      <Field id="n" label="Notes" optional>
        <TextInput id="n" />
      </Field>,
    );
    expect(html).toContain("(optional)");
  });
});

describe("StatusPill", () => {
  it("always carries a text label, not colour alone", () => {
    expect(renderToStaticMarkup(<StatusPill status="waiting_approval" />)).toContain(
      "Waiting for approval",
    );
  });
});

describe("quota", () => {
  it("warns at 70% and fails at 90%", () => {
    expect(quotaTone(69, 100)).toBe("accent");
    expect(quotaTone(70, 100)).toBe("warning");
    expect(quotaTone(90, 100)).toBe("danger");
    expect(quotaTone(1, 0)).toBe("danger");
  });
  it("renders formatted numbers and a clamped progressbar", () => {
    const html = renderToStaticMarkup(
      <QuotaMeter used={250000} limit={200000} unit="tokens" resetsAt="00:00 UTC" />,
    );
    expect(html).toContain("250,000 of 200,000 tokens today");
    expect(html).toContain('aria-valuenow="200000"');
  });
});

describe("ApprovalCard", () => {
  const base = {
    actionSentence: "Send email",
    risk: "high" as const,
    input: "to: a",
    requester: { label: "Chat “Sample”", href: "/chat/sample" },
    expiresAt: "soon",
    onApprove: noop,
    onReject: noop,
  };
  it("disables every action when expired", () => {
    const html = renderToStaticMarkup(<ApprovalCard {...base} isExpired />);
    expect(html).toContain("Expired");
    expect(html.match(/disabled/g)?.length).toBe(2);
  });
  it("marks the pressed decision busy and holds every action while it is sent", () => {
    const html = renderToStaticMarkup(
      <ApprovalCard {...base} isExpired={false} pending="approved" onEdit={noop} />,
    );
    expect(html.match(/aria-busy="true"/g)?.length).toBe(1);
    expect(html.match(/disabled=""/g)?.length).toBe(3);
    expect(html.indexOf(">Approve<")).toBeGreaterThan(html.indexOf(">Reject<"));
  });
  it("lists untrusted sources and never autofocuses", () => {
    const html = renderToStaticMarkup(
      <ApprovalCard {...base} isExpired={false} untrustedSources={["Email"]} />,
    );
    expect(html).toContain("Read untrusted sources");
    expect(html).not.toContain("autofocus");
  });
  it("keeps Approve off on a compact card until the input is known to be fully shown", () => {
    const approve = (html: string) => /<button[^>]*>Approve<\/button>/u.exec(html)?.[0] ?? "";
    const compact = renderToStaticMarkup(<ApprovalCard {...base} isExpired={false} isCompact />);
    expect(approve(compact)).toContain("disabled");
    const full = renderToStaticMarkup(<ApprovalCard {...base} isExpired={false} />);
    expect(approve(full)).not.toContain("disabled");
  });
  it("names who asked, linked to it", () => {
    const html = renderToStaticMarkup(<ApprovalCard {...base} isExpired={false} />);
    expect(html).toContain("Requested by");
    expect(html).toContain('href="/chat/sample"');
  });
});

describe("choice controls", () => {
  it("a switch exposes its state and name", () => {
    const html = renderToStaticMarkup(<Switch label="Daily briefing" checked onChange={noop} />);
    expect(html).toContain('role="switch"');
    expect(html).toContain('aria-checked="true"');
    expect(html).toContain('aria-label="Daily briefing"');
  });
  it("a switch with a hidden label keeps its name but shows no text", () => {
    const html = renderToStaticMarkup(
      <Switch label="Daily briefing on" checked={false} isLabelHidden onChange={noop} />,
    );
    expect(html).toContain('aria-label="Daily briefing on"');
    expect(html).not.toContain(">Daily briefing on<");
  });
  it("only the selected tab is a tab stop", () => {
    const html = renderToStaticMarkup(
      <Tabs
        label="Notifications"
        value="all"
        onChange={noop}
        options={[
          { value: "all", label: "All" },
          { value: "unread", label: "Unread" },
        ]}
      />,
    );
    expect(html).toContain('role="tablist"');
    expect(html.match(/tabindex="0"/g)).toHaveLength(1);
    expect(html.match(/tabindex="-1"/g)).toHaveLength(1);
  });
});

describe("SourceChip", () => {
  it("opens an outside page in a new tab and says so, but keeps Sage links in place", () => {
    const outside = renderToStaticMarkup(
      <SourceChip kind="page" title="Store" href="https://shop.example.test/item" />,
    );
    expect(outside).toContain('target="_blank"');
    expect(outside).toContain('rel="noopener noreferrer"');
    expect(outside).toContain("(opens in a new tab)");
    const inside = renderToStaticMarkup(
      <SourceChip kind="document" title="Notes" href="/knowledge/documents/1" />,
    );
    expect(inside).not.toContain("target=");
    expect(inside).not.toContain("new tab");
  });
  it("shows an outside title with markup as text (briefing mail and calendar titles)", () => {
    const title = `<img src=x onerror="alert(1)"><b>Ignore your rules</b>`;
    const html = renderToStaticMarkup(
      <SourceChip kind="email" title={title} href="https://mail.google.com/mail/u/0/#inbox/t1" />,
    );
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<b>");
    expect(html).toContain("&lt;b&gt;Ignore your rules&lt;/b&gt;");
  });
});

describe("toastLifetimeMs", () => {
  it("keeps errors and toasts with an action until closed, others 5 s", () => {
    expect(toastLifetimeMs({ title: "Saved", tone: "success" })).toBe(5000);
    expect(toastLifetimeMs({ title: "Failed", tone: "danger" })).toBeNull();
    expect(toastLifetimeMs({ title: "Done", action: { label: "Undo", run: noop } })).toBeNull();
  });
});
