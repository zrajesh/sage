"use client";
/**
 * One integration card (design 04 section 16): name, account, health and the sources it makes
 * available, with Connect, Reconnect, Check now and Disconnect. The Manage sheet with tool
 * permissions and history comes with the full Integrations screens (task 5.6).
 * Public: IntegrationCard.
 */
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/surface";
import type { IntegrationSummary } from "@/contracts/integrations";

const STATUS = {
  connected: { label: "Connected", tone: "success" },
  needs_reconnect: { label: "Reconnect needed", tone: "warning" },
  not_connected: { label: "Not connected", tone: "neutral" },
} as const;

const DESCRIPTIONS: Record<IntegrationSummary["provider"], string> = {
  github: "Repositories, issues, pull requests and checks. Read only unless you allow writes.",
  google: "Gmail and Calendar. Sage reads; nothing is sent or changed without your approval.",
};

function formatChecked(value: string | null): string {
  if (value === null) return "Not checked yet";
  const when = new Date(value).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  return `Checked ${when}`;
}

type Actions = {
  onConnect: () => void;
  onCheck: () => void;
  onDisconnect: () => void;
  isBusy: boolean;
};

function CardActions({ status, actions }: { status: string; actions: Actions }) {
  const { onConnect, onCheck, onDisconnect, isBusy } = actions;
  if (status === "not_connected") {
    return (
      <Button variant="primary" size="sm" onClick={onConnect}>
        Connect
      </Button>
    );
  }
  return (
    <>
      {status === "needs_reconnect" ? (
        <Button variant="primary" size="sm" onClick={onConnect}>
          Reconnect
        </Button>
      ) : (
        <Button size="sm" onClick={onCheck} loading={isBusy}>
          Check now
        </Button>
      )}
      <Button variant="destructive-ghost" size="sm" onClick={onDisconnect}>
        Disconnect
      </Button>
    </>
  );
}

export function IntegrationCard(props: { integration: IntegrationSummary } & Actions) {
  const { integration, ...actions } = props;
  const { provider, name, status, accountLabel, lastCheckedAt, sources } = integration;
  const { label, tone } = STATUS[status];
  return (
    <Card title={name} description={DESCRIPTIONS[provider]}>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Badge tone={tone}>{label}</Badge>
          {accountLabel === null ? null : <span className="text-muted">{accountLabel}</span>}
          {status === "not_connected" ? null : (
            <span className="text-muted">{formatChecked(lastCheckedAt)}</span>
          )}
        </div>
        {status === "not_connected" ? null : (
          <ul className="flex flex-wrap gap-2 text-sm" aria-label={`${name} sources`}>
            {sources.map(({ id, label: sourceLabel, isAvailable }) => (
              <li key={id}>
                <Badge tone={isAvailable ? "info" : "neutral"}>
                  {sourceLabel}: {isAvailable ? "available" : "not available"}
                </Badge>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          <CardActions status={status} actions={actions} />
        </div>
      </div>
    </Card>
  );
}
