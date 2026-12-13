"use client";
/**
 * Manage sheet of a connected integration (design 04 section 16; PRD INT): account, granted scopes
 * (read only), tool permissions (Off, Ask every time, Automatic where allowed; sensitive and acting
 * tools always ask and show a lock), health with Check now, and recent history. The footer's
 * Disconnect opens the confirm dialog owned by the page. Public: ManageSheet.
 */
import { useCallback, useEffect, useRef, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";
import type {
  IntegrationHistoryEntry,
  IntegrationSummary,
  ToolPermissionMode,
} from "@/contracts/integrations";
import { LoadView } from "@/features/shell/load-view";
import { useLoad } from "@/features/shell/use-load";
import { fetchManage, saveToolMode } from "./api";
import { ToolRow } from "./tool-row";
import { useRowSaves } from "./use-row-saves";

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

/** Calls `reload` whenever `key` changes after the first render. */
function useReloadOnChange(key: string, reload: () => Promise<void>) {
  const shown = useRef(key);
  useEffect(() => {
    if (shown.current === key) return;
    shown.current = key;
    void reload();
  }, [key, reload]);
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
  // A check (Check now) can add a history entry, such as a failure: load tools and history again.
  useReloadOnChange(`${lastCheckedAt ?? ""}|${lastErrorCode ?? ""}`, reload);
  return (
    <div className="flex flex-col gap-5">
      <Section title="Account">
        <p className="text-sm">{accountLabel ?? "Unknown account"}</p>
      </Section>
      <Section title="Granted access">
        {scopes.length === 0 ? (
          <p className="text-sm text-muted">No access was granted.</p>
        ) : (
          <ul className="flex flex-wrap gap-2" aria-label="Granted scopes">
            {scopes.map((scope) => (
              <li key={scope}>
                <Badge tone="neutral">{scope}</Badge>
              </li>
            ))}
          </ul>
        )}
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
              {tools.length === 0 ? (
                <p className="text-sm text-muted">This integration offers no tools.</p>
              ) : (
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
              )}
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
