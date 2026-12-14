import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { IntegrationSummary, IntegrationTool } from "@/contracts/integrations";
import { IntegrationCard } from "./integration-card";
import { ToolRow } from "./tool-row";

const noop = () => undefined;

const github: IntegrationSummary = {
  provider: "github",
  name: "GitHub",
  status: "connected",
  accountLabel: "octo-sim",
  scopes: [],
  connectedAt: "2026-12-01T08:00:00.000Z",
  lastCheckedAt: null,
  lastErrorCode: null,
  sources: [
    { id: "github", label: "Repositories", isAvailable: true },
    { id: "gmail", label: "Mail", isAvailable: false },
  ],
};

const card = (integration: IntegrationSummary) =>
  renderToStaticMarkup(
    <IntegrationCard integration={integration} onConnect={noop} onManage={noop} />,
  );

describe("IntegrationCard", () => {
  it("shows a connected account with its sources and Manage only", () => {
    const html = card(github);
    expect(html).toContain("Connected");
    expect(html).toContain("octo-sim");
    expect(html).toContain("Not checked yet");
    expect(html).toContain('aria-label="GitHub sources"');
    expect(html).toContain("Repositories: available");
    expect(html).toContain("Mail: not available");
    expect(html).toContain(">Manage<");
    expect(html).not.toContain(">Connect<");
    expect(html).not.toContain(">Reconnect<");
  });

  it("offers Reconnect next to Manage when the connection needs attention", () => {
    const html = card({ ...github, status: "needs_reconnect" });
    expect(html).toContain("Reconnect needed");
    expect(html).toContain(">Reconnect<");
    expect(html).toContain(">Manage<");
  });

  it("offers only Connect and hides sources and check time when not connected", () => {
    const html = card({ ...github, status: "not_connected", accountLabel: null });
    expect(html).toContain("Not connected");
    expect(html).toContain(">Connect<");
    expect(html).not.toContain(">Manage<");
    expect(html).not.toContain("sources");
    expect(html).not.toContain("Not checked yet");
  });
});

const tool: IntegrationTool = {
  id: "github.issues.read",
  label: "Read issues",
  risk: "read",
  mode: "ask",
  canAllow: true,
};

/** The label of the option marked as chosen. */
const checkedOption = (html: string) =>
  /role="radio" aria-checked="true"[^>]*>([^<]*)/.exec(html)?.[1];

const row = ({
  tool: shown,
  pendingMode,
}: {
  tool: IntegrationTool;
  pendingMode?: IntegrationTool["mode"];
}) =>
  renderToStaticMarkup(
    <ul>
      <ToolRow tool={shown} pendingMode={pendingMode} onChange={noop} />
    </ul>,
  );

describe("ToolRow", () => {
  it("offers Off, Ask every time and Automatic for a tool that may run on its own", () => {
    const html = row({ tool });
    expect(html).toContain("Read issues");
    expect(html).toContain(">Read<");
    expect(html).toContain('aria-label="Permission for Read issues"');
    for (const label of ["Off", "Ask every time", "Automatic"]) expect(html).toContain(label);
    expect(html).not.toContain("Always asks");
    expect(html).not.toContain("Saving…");
  });

  it("locks an acting tool to asking: no Automatic, a lock and 'Always asks'", () => {
    const html = row({
      tool: { ...tool, label: "Comment on issues", risk: "external_write", canAllow: false },
    });
    expect(html).toContain("External write");
    expect(html).toContain("Always asks");
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain("Automatic");
  });

  it("shows the pending choice as selected while it saves", () => {
    const html = row({ tool, pendingMode: "off" });
    expect(html).toContain("Saving…");
    expect(checkedOption(html)).toBe("Off");
    expect(checkedOption(row({ tool }))).toBe("Ask every time");
  });
});
