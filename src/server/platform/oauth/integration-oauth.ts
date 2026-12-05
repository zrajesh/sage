/**
 * Integration OAuth factory (ADR-056). Responsibility: pick the real authorization server adapter or
 * the simulator per provider from configuration. Real adapters arrive with GitHub (5.2) and Google
 * (5.3, 5.4); until then a provider switched to "real", or any provider in production, fails fast.
 * The simulators live once per process so a connect started by one request can finish in the next.
 * Public: integrationOAuth(config).
 */
import type { Config } from "../config/config";
import { ProviderNotConfiguredError } from "../errors";
import { createSimulatedOAuth, type SimulatedOAuth } from "./simulated-oauth";
import { REQUESTED_SCOPES, type IntegrationOAuth, type IntegrationProvider } from "./types";

const simulators = new Map<IntegrationProvider, SimulatedOAuth>();

function simulatorFor(provider: IntegrationProvider): SimulatedOAuth {
  const existing = simulators.get(provider);
  if (existing !== undefined) {
    return existing;
  }
  const created = createSimulatedOAuth(provider, REQUESTED_SCOPES[provider]);
  simulators.set(provider, created);
  return created;
}

export function integrationOAuth(
  config: Pick<Config, "providers" | "environment">,
  provider: IntegrationProvider,
): IntegrationOAuth {
  const { providers, environment } = config;
  if (providers[provider] === "real" || environment === "production") {
    throw new ProviderNotConfiguredError(`${provider} integration`);
  }
  return simulatorFor(provider);
}
