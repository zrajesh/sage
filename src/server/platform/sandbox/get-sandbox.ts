/**
 * The sandbox for this environment (ADR-086). A local development or test machine uses the
 * simulated sandbox; a hosted deployment has none until the hosted sandbox is configured, so tools
 * that need one are not offered rather than falling back to the simulator.
 * Public: getSandbox(), getBrowser().
 */
import { getConfig } from "@/server/platform/config/config";
import type { Browser } from "./browser-types";
import { createSimulatedBrowser } from "./simulated-browser";
import { createSimulatedSandbox } from "./simulated-sandbox";
import type { Sandbox } from "./types";

let shared: Sandbox | undefined;
let sharedBrowser: Browser | undefined;

export function getSandbox(): Sandbox | undefined {
  const { isSimulatedSandboxAllowed } = getConfig();
  if (!isSimulatedSandboxAllowed) return undefined;
  shared ??= createSimulatedSandbox();
  return shared;
}

/** The sandboxed browser for this environment, under the same rule as getSandbox (ADR-087). */
export function getBrowser(): Browser | undefined {
  const { isSimulatedSandboxAllowed } = getConfig();
  if (!isSimulatedSandboxAllowed) return undefined;
  sharedBrowser ??= createSimulatedBrowser();
  return sharedBrowser;
}
