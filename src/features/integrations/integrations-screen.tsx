"use client";
/**
 * Integrations page (design 04 section 16): Connected and Available sections of integration cards.
 * The connect callback returns here with `?connected=` or `?error=`, shown once as a banner.
 * Manage opens the sheet with health, tool permissions and history; Disconnect asks first and says
 * what will be deleted. Public: IntegrationsScreen.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Banner } from "@/components/ui/surface";
import { useToast } from "@/components/ui/toast";
import type {
  ConnectError,
  IntegrationList,
  IntegrationProviderId,
  IntegrationSummary,
} from "@/contracts/integrations";
import { LoadView } from "@/features/shell/load-view";
import { useLoad, type LoadView as LoadViewState } from "@/features/shell/use-load";
import { checkHealth, connectUrl, disconnect, fetchIntegrations } from "./api";
import { GithubRepositories } from "./github-repositories";
import { IntegrationCard } from "./integration-card";
import { ManageSheet } from "./manage-sheet";
import { McpServers } from "./mcp-servers";

const CONNECT_ERRORS: Record<ConnectError, string> = {
  denied: "Access was not granted, so nothing was connected.",
  expired: "The connection request expired. Try connecting again.",
  unavailable: "The service did not answer. Try connecting again in a few minutes.",
};

/** What the connect callback reported; both null when the page was opened directly. */
export type ConnectOutcome = {
  connected: IntegrationProviderId | null;
  error: ConnectError | null;
};

function OutcomeBanner({ outcome }: { outcome: ConnectOutcome }) {
  const { connected, error } = outcome;
  if (error !== null) {
    return <Banner tone="danger">{CONNECT_ERRORS[error]}</Banner>;
  }
  return connected === null ? null : (
    <Banner>Connected. Sage can now read what you granted.</Banner>
  );
}

function useIntegrationActions(reload: () => Promise<void>) {
  const toast = useToast();
  const [checking, setChecking] = useState<IntegrationProviderId | null>(null);
  const check = async (provider: IntegrationProviderId) => {
    setChecking(provider);
    const isChecked = await checkHealth(provider);
    setChecking(null);
    if (!isChecked) {
      toast({
        tone: "danger",
        title: "Could not check now.",
        action: { label: "Retry", run: () => void check(provider) },
      });
    }
    await reload();
  };
  const remove = async (provider: IntegrationProviderId) => {
    const result = await disconnect(provider);
    if (result === null) {
      toast({
        tone: "danger",
        title: "Could not disconnect.",
        action: { label: "Retry", run: () => void remove(provider) },
      });
    } else if (result.isRevokedAtProvider) {
      toast({ tone: "success", title: "Disconnected and access revoked" });
    } else {
      toast({
        tone: "neutral",
        title: "Disconnected. The service could not be reached: revoke access there too.",
      });
    }
    await reload();
  };
  return { checking, check, remove };
}

/** The managed integration while it is still connected; the sheet closes once it is not. */
function managedOf(
  view: LoadViewState<IntegrationList>,
  provider: IntegrationProviderId | null,
): IntegrationSummary | null {
  if (provider === null || view.kind !== "loaded") return null;
  const { value } = view;
  const found = value.integrations.find((entry) => entry.provider === provider);
  return found === undefined || found.status === "not_connected" ? null : found;
}

function ManagedSheet(props: {
  integration: IntegrationSummary | null;
  isChecking: boolean;
  onCheck: (provider: IntegrationProviderId) => Promise<void>;
  onClose: () => void;
  onDisconnect: (integration: IntegrationSummary) => void;
}) {
  const { integration, isChecking, onCheck, onClose, onDisconnect } = props;
  return (
    <ManageSheet
      integration={integration}
      isChecking={isChecking}
      onCheck={() => {
        if (integration !== null) void onCheck(integration.provider);
      }}
      onClose={onClose}
      onDisconnect={() => {
        if (integration !== null) onDisconnect(integration);
      }}
    />
  );
}

function IntegrationSections(props: {
  integrations: IntegrationSummary[];
  cardFor: (integration: IntegrationSummary) => ReactNode;
}) {
  const { integrations, cardFor } = props;
  const connected = integrations.filter(({ status }) => status !== "not_connected");
  const available = integrations.filter(({ status }) => status === "not_connected");
  const isGithubConnected = connected.some(
    ({ provider, status }) => provider === "github" && status === "connected",
  );
  return (
    <>
      {connected.length === 0 ? null : (
        <section aria-labelledby="connected-heading" className="flex flex-col gap-3">
          <h2 id="connected-heading" className="text-lg font-semibold">
            Connected
          </h2>
          <div className="grid gap-3 md:grid-cols-2">{connected.map(cardFor)}</div>
          {isGithubConnected ? <GithubRepositories /> : null}
        </section>
      )}
      {available.length === 0 ? null : (
        <section aria-labelledby="available-heading" className="flex flex-col gap-3">
          <h2 id="available-heading" className="text-lg font-semibold">
            Available
          </h2>
          <div className="grid gap-3 md:grid-cols-2">{available.map(cardFor)}</div>
        </section>
      )}
    </>
  );
}

const NO_OUTCOME: ConnectOutcome = { connected: null, error: null };

/** Shows the callback's outcome once: the query is dropped so a reload or later action hides it. */
function useOutcome(initial: ConnectOutcome) {
  const [outcome, setOutcome] = useState(initial);
  useEffect(() => {
    window.history.replaceState(null, "", "/integrations");
  }, []);
  const clear = () => {
    setOutcome(NO_OUTCOME);
  };
  return { outcome, clear };
}

export function IntegrationsScreen(props: { outcome: ConnectOutcome }) {
  const { outcome, clear } = useOutcome(props.outcome);
  const load = useCallback(() => fetchIntegrations(), []);
  const { view, reload } = useLoad(load);
  const { checking, check, remove } = useIntegrationActions(reload);
  const [leaving, setLeaving] = useState<IntegrationSummary | null>(null);
  const [isLeavingPending, setLeavingPending] = useState(false);
  const [managing, setManaging] = useState<IntegrationProviderId | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const { provider: leavingProvider, name: leavingName } = leaving ?? { provider: null, name: "" };

  // The dialog stays open with progress until the disconnect settles; its trigger (in the sheet)
  // is gone by then, so focus moves to the page heading once the dialog has closed.
  const confirmDisconnect = async () => {
    if (leavingProvider === null) return;
    clear();
    setLeavingPending(true);
    await remove(leavingProvider);
    flushSync(() => {
      setLeavingPending(false);
      setLeaving(null);
    });
    headingRef.current?.focus();
  };

  const cardFor = (integration: IntegrationSummary) => (
    <IntegrationCard
      key={integration.provider}
      integration={integration}
      onConnect={() => {
        window.location.assign(connectUrl(integration.provider));
      }}
      onManage={() => {
        setManaging(integration.provider);
      }}
    />
  );

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-semibold">
        Integrations
      </h1>
      <OutcomeBanner outcome={outcome} />
      <LoadView view={view} what="integrations" onRetry={() => void reload()}>
        {({ integrations }) => (
          <IntegrationSections integrations={integrations} cardFor={cardFor} />
        )}
      </LoadView>
      <McpServers />
      <ManagedSheet
        integration={managedOf(view, managing)}
        isChecking={checking !== null && checking === managing}
        onCheck={check}
        onClose={() => {
          setManaging(null);
        }}
        onDisconnect={(integration) => {
          setManaging(null);
          setLeaving(integration);
        }}
      />
      <ConfirmDialog
        open={leaving !== null}
        onClose={() => {
          setLeaving(null);
        }}
        title={`Disconnect ${leavingName}?`}
        description="Sage revokes its access and deletes the stored credentials. Its tools stop working until you connect again."
        confirmLabel="Disconnect"
        pending={isLeavingPending}
        onConfirm={() => void confirmDisconnect()}
      />
    </div>
  );
}
