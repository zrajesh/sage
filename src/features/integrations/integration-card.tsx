"use client";
/**
 * One integration card (design 04 section 16): name, account, health and the sources it makes
 * available, with Connect, Reconnect (needs attention) or Manage (connected), which opens the Manage
 * sheet with health, tool permissions, history and Disconnect.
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
  onManage: () => void;
};

function CardActions({ status, actions }: { status: string; actions: Actions }) {
  const { onConnect, onManage } = actions;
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
      ) : null}
      <Button variant="secondary" size="sm" onClick={onManage}>
        Manage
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
