/**
 * Simulated Web Push: records messages in memory instead of sending. Endpoints containing "/gone/"
 * answer as a dropped subscription, so tests can cover clean-up. Its public key is a real P-256 key
 * made once per process, so a browser can subscribe with it; nothing is ever pushed to that browser.
 * Public: createSimulatedPush().
 */
import { generateKeyPairSync } from "node:crypto";
import type { PushMessage, PushProvider, PushTarget } from "./types";

export type SimulatedPush = PushProvider & {
  readonly sent: readonly { endpoint: string; message: PushMessage }[];
};

let processKey: string | undefined;

/** Uncompressed P-256 point (0x04, x, y) as base64url: the form `applicationServerKey` takes. */
function simulatedPublicKey(): string {
  if (processKey !== undefined) return processKey;
  const { publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const { x = "", y = "" } = publicKey.export({ format: "jwk" });
  const point = Buffer.concat([
    Buffer.from([4]),
    Buffer.from(x, "base64url"),
    Buffer.from(y, "base64url"),
  ]);
  processKey = point.toString("base64url");
  return processKey;
}

export function createSimulatedPush(): SimulatedPush {
  const sent: { endpoint: string; message: PushMessage }[] = [];
  return {
    id: "simulated-push",
    publicKey: simulatedPublicKey(),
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
