/**
 * Simulated Web Push: records messages in memory instead of sending. Endpoints containing "/gone/"
 * answer as a dropped subscription, so tests can cover clean-up. Public: createSimulatedPush().
 */
import type { PushMessage, PushProvider, PushTarget } from "./types";

export type SimulatedPush = PushProvider & {
  readonly sent: readonly { endpoint: string; message: PushMessage }[];
};

export function createSimulatedPush(): SimulatedPush {
  const sent: { endpoint: string; message: PushMessage }[] = [];
  return {
    id: "simulated-push",
    sent,
    send: (target: PushTarget, message: PushMessage) => {
      const { endpoint } = target;
      if (endpoint.includes("/gone/")) {
        return Promise.resolve("gone");
      }
      sent.push({ endpoint, message });
      return Promise.resolve("sent");
    },
  };
}
