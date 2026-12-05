/**
 * Integration catalog (PRD INT, GH, GML, CAL; ADR-056). Responsibility: the fixed list of providers
 * the owner can connect, their display names, and the sources each provides with the scope a
 * source needs. Public: INTEGRATION_CATALOG, SOURCE_REQUIREMENTS, sourcesOf(provider).
 */
import {
  INTEGRATION_SOURCE_VALUES,
  type IntegrationProviderId,
  type IntegrationSource,
} from "@/contracts/integrations";

export const INTEGRATION_CATALOG: readonly { provider: IntegrationProviderId; name: string }[] = [
  { provider: "github", name: "GitHub" },
  { provider: "google", name: "Google" },
];

export const SOURCE_REQUIREMENTS: Record<
  IntegrationSource,
  { provider: IntegrationProviderId; scope: string; label: string }
> = {
  github: { provider: "github", scope: "repositories:read", label: "Repositories" },
  gmail: { provider: "google", scope: "gmail.readonly", label: "Gmail" },
  calendar: { provider: "google", scope: "calendar.readonly", label: "Calendar" },
};

export function sourcesOf(provider: IntegrationProviderId): IntegrationSource[] {
  return INTEGRATION_SOURCE_VALUES.filter(
    (source) => SOURCE_REQUIREMENTS[source].provider === provider,
  );
}
