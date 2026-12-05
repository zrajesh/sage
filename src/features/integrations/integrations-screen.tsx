"use client";
/**
 * Integrations page (design 04 section 16): Connected and Available sections of integration cards.
 * The connect callback returns here with `?connected=` or `?error=`, shown once as a banner.
 * Disconnect asks first and lists what will be deleted. Public: IntegrationsScreen.
 */
import { useCallback, useEffect, useState } from "react";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Banner } from "@/components/ui/surface";
import { useToast } from "@/components/ui/toast";
import type {
  ConnectError,
  IntegrationProviderId,
  IntegrationSummary,
} from "@/contracts/integrations";
import { LoadView } from "@/features/shell/load-view";
import { useLoad } from "@/features/shell/use-load";
import { checkHealth, connectUrl, disconnect, fetchIntegrations } from "./api";
import { GithubRepositories } from "./github-repositories";
import { IntegrationCard } from "./integration-card";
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
    if (!isChecked) toast({ tone: "danger", title: "Could not check now. Try again." });
    await reload();
  };
  const remove = async (provider: IntegrationProviderId) => {
    const result = await disconnect(provider);
    if (result === null) {
      toast({ tone: "danger", title: "Could not disconnect. Try again." });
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
  const { provider: leavingProvider, name: leavingName } = leaving ?? { provider: null, name: "" };

  const cardFor = (integration: IntegrationSummary) => (
    <IntegrationCard
      key={integration.provider}
      integration={integration}
      isBusy={checking === integration.provider}
      onConnect={() => {
        window.location.assign(connectUrl(integration.provider));
      }}
      onCheck={() => void check(integration.provider)}
      onDisconnect={() => {
        setLeaving(integration);
      }}
    />
  );

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <h1 className="text-2xl font-semibold">Integrations</h1>
      <OutcomeBanner outcome={outcome} />
      <LoadView view={view} what="integrations" onRetry={() => void reload()}>
        {({ integrations }) => {
          const connected = integrations.filter(({ status }) => status !== "not_connected");
          const available = integrations.filter(({ status }) => status === "not_connected");
          return (
            <>
              {connected.length === 0 ? null : (
                <section aria-labelledby="connected-heading" className="flex flex-col gap-3">
                  <h2 id="connected-heading" className="text-lg font-semibold">
                    Connected
                  </h2>
                  <div className="grid gap-3 md:grid-cols-2">{connected.map(cardFor)}</div>
                  {connected.some(
                    ({ provider, status }) => provider === "github" && status === "connected",
                  ) ? (
                    <GithubRepositories />
                  ) : null}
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
        }}
      </LoadView>
      <McpServers />
      <ConfirmDialog
        open={leaving !== null}
        onClose={() => {
          setLeaving(null);
        }}
        title={`Disconnect ${leavingName}?`}
        description="Sage revokes its access and deletes the stored credentials. Its tools stop working until you connect again."
        confirmLabel="Disconnect"
        onConfirm={() => {
          clear();
          if (leavingProvider !== null) void remove(leavingProvider);
          setLeaving(null);
        }}
      />
    </div>
  );
}
