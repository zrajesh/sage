/**
 * The sandbox for this environment (ADR-086). A local development or test machine uses the
 * simulated sandbox; a hosted deployment has none until the hosted sandbox is configured, so tools
 * that need one are not offered rather than falling back to the simulator. Public: getSandbox().
 */
import { getConfig } from "@/server/platform/config/config";
import { createSimulatedSandbox } from "./simulated-sandbox";
import type { Sandbox } from "./types";

let shared: Sandbox | undefined;

export function getSandbox(): Sandbox | undefined {
  const { isSimulatedSandboxAllowed } = getConfig();
  if (!isSimulatedSandboxAllowed) return undefined;
  shared ??= createSimulatedSandbox();
  return shared;
}
