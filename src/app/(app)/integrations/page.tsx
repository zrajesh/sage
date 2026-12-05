/** Integrations page; the connect callback returns here with `?connected=` or `?error=`. */
import { CONNECT_ERROR_VALUES, INTEGRATION_PROVIDER_VALUES } from "@/contracts/integrations";
import {
  IntegrationsScreen,
  type ConnectOutcome,
} from "@/features/integrations/integrations-screen";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function outcomeOf(params: Record<string, string | string[] | undefined>): ConnectOutcome {
  const { connected, error } = params;
  return {
    connected: INTEGRATION_PROVIDER_VALUES.find((value) => value === connected) ?? null,
    error: CONNECT_ERROR_VALUES.find((value) => value === error) ?? null,
  };
}

export default async function IntegrationsPage({ searchParams }: { searchParams: SearchParams }) {
  return <IntegrationsScreen outcome={outcomeOf(await searchParams)} />;
}
