"use client";
/**
 * Manage sheet of a connected integration (design 04 section 16; PRD INT): account, granted scopes
 * (read only), tool permissions (Off, Ask every time, Automatic where allowed; sensitive and acting
 * tools always ask and show a lock), health with Check now, and recent history. The footer's
 * Disconnect opens the confirm dialog owned by the page. Public: ManageSheet.
 */
import { useCallback, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/controls";
import { Sheet } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import type {
  IntegrationHistoryEntry,
  IntegrationSummary,
  IntegrationTool,
  ToolPermissionMode,
} from "@/contracts/integrations";
import { LoadView } from "@/features/shell/load-view";
import { useLoad } from "@/features/shell/use-load";
import { fetchManage, saveToolMode } from "./api";
import { useRowSaves } from "./use-row-saves";

const RISK_LABELS: Record<
  IntegrationTool["risk"],
  { label: string; tone: "neutral" | "info" | "warning" | "danger" }
> = {
  read: { label: "Read", tone: "neutral" },
  internal_write: { label: "Internal write", tone: "info" },
  external_write: { label: "External write", tone: "warning" },
  sensitive: { label: "Sensitive", tone: "danger" },
};

const ALL_MODES = [
  { value: "off", label: "Off" },
  { value: "ask", label: "Ask" },
  { value: "allow", label: "Automatic" },
] as const satisfies readonly { value: ToolPermissionMode; label: string }[];

const ASKING_MODES = ALL_MODES.slice(0, 2);

const ACTION_LABELS: Record<string, string> = {
  "integration.connected": "Connected",
  "integration.disconnected": "Disconnected",
  "integration.failed": "Access failed",
  "tool.permission_changed": "Permission changed",
  "tool.ok": "Tool ran",
  "tool.failed": "Tool failed",
  "tool.denied": "Tool switched off",
  "tool.refused": "Tool refused",
  "tool.invalid_input": "Tool refused its input",
  "tool.needs_approval": "Waited for approval",
};

const when = (value: string) =>
  new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

function LockMark() {
  return (
    <svg
      aria-hidden="true"
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M6 11h12v9H6zM8 11V8a4 4 0 018 0v3" />
    </svg>
  );
}

function ToolRow(props: {
  tool: IntegrationTool;
  pendingMode: ToolPermissionMode | undefined;
  onChange: (mode: ToolPermissionMode) => void;
}) {
  const { tool, pendingMode, onChange } = props;
  const { label, risk, mode, canAllow } = tool;
  const { label: riskLabel, tone } = RISK_LABELS[risk];
  return (
    <li className="flex flex-col gap-2 border-t border-border py-3 first:border-t-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">{label}</span>
        <Badge tone={tone}>{riskLabel}</Badge>
        {canAllow ? null : (
          <span className="inline-flex items-center gap-1 text-xs text-muted">
            <LockMark />
            Always asks
          </span>
        )}
      </div>
      <div>
        <SegmentedControl
          label={`Permission for ${label}`}
          options={canAllow ? ALL_MODES : ASKING_MODES}
          value={pendingMode ?? mode}
          onChange={onChange}
          activation="manual"
        />
        <span role="status" className="ml-2 text-xs text-muted">
          {pendingMode === undefined ? "" : "Saving…"}
        </span>
      </div>
    </li>
  );
}

function History({ entries }: { entries: IntegrationHistoryEntry[] }) {
  if (entries.length === 0) {
    return <p className="text-sm text-muted">Nothing has happened yet.</p>;
  }
  return (
    <ul className="flex flex-col gap-1 text-sm" aria-label="History">
      {entries.map(({ id, at, action, target }) => (
        <li key={id} className="flex flex-wrap gap-x-2">
          <span className="text-muted">{when(at)}</span>
          <span>{ACTION_LABELS[action] ?? action}</span>
          {target.includes(".") ? (
            <span className="font-mono text-xs break-all text-muted">{target}</span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function Section(props: { title: string; children: ReactNode }) {
  const { title, children } = props;
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function ManageBody(props: {
  integration: IntegrationSummary;
  isChecking: boolean;
  onCheck: () => void;
}) {
  const { integration, isChecking, onCheck } = props;
  const { provider, accountLabel, scopes, lastCheckedAt, lastErrorCode } = integration;
  const toast = useToast();
  const load = useCallback(() => fetchManage(provider), [provider]);
  const { view, reload } = useLoad(load);
  const save = useCallback(
    (toolId: string, mode: ToolPermissionMode) => saveToolMode(provider, toolId, mode),
    [provider],
  );
  const onFailure = useCallback(() => {
    toast({ tone: "danger", title: "Could not save. Try again." });
  }, [toast]);
  const { pending, change } = useRowSaves({ save, reload, onFailure });
  return (
    <div className="flex flex-col gap-5">
      <Section title="Account">
        <p className="text-sm">{accountLabel ?? "Unknown account"}</p>
      </Section>
      <Section title="Granted access">
        <ul className="flex flex-wrap gap-2" aria-label="Granted scopes">
          {scopes.map((scope) => (
            <li key={scope}>
              <Badge tone="neutral">{scope}</Badge>
            </li>
          ))}
        </ul>
      </Section>
      <Section title="Health">
        <p className="text-sm text-muted">
          {lastCheckedAt === null ? "Not checked yet" : `Checked ${when(lastCheckedAt)}`}
          {lastErrorCode === null ? "" : `. Last problem: ${lastErrorCode.replaceAll("_", " ")}`}
        </p>
        <div>
          <Button size="sm" loading={isChecking} onClick={onCheck}>
            Check now
          </Button>
        </div>
      </Section>
      <LoadView view={view} what="tools and history" onRetry={() => void reload()}>
        {({ tools, history }) => (
          <>
            <Section title="Tool permissions">
              <ul aria-label="Tool permissions">
                {tools.map((tool) => (
                  <ToolRow
                    key={tool.id}
                    tool={tool}
                    pendingMode={pending.get(tool.id)}
                    onChange={(mode) => {
                      change(tool.id, mode);
                    }}
                  />
                ))}
              </ul>
            </Section>
            <Section title="History">
              <History entries={history} />
            </Section>
          </>
        )}
      </LoadView>
    </div>
  );
}

export function ManageSheet(props: {
  integration: IntegrationSummary | null;
  isChecking: boolean;
  onCheck: () => void;
  onClose: () => void;
  onDisconnect: () => void;
}) {
  const { integration, isChecking, onCheck, onClose, onDisconnect } = props;
  const { name, provider } = integration ?? { name: "", provider: null };
  return (
    <Sheet
      open={integration !== null}
      onClose={onClose}
      title={`Manage ${name}`}
      footer={
        <Button variant="destructive-ghost" onClick={onDisconnect}>
          Disconnect
        </Button>
      }
    >
      {integration === null ? null : (
        <ManageBody
          key={provider}
          integration={integration}
          isChecking={isChecking}
          onCheck={onCheck}
        />
      )}
    </Sheet>
  );
}
