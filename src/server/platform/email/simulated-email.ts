/**
 * Simulated email: records messages in memory instead of sending. Tests read `outbox`.
 * Public: createSimulatedEmail().
 */
import type { EmailProvider, OutgoingEmail } from "./types";

export type SimulatedEmail = EmailProvider & { readonly outbox: readonly OutgoingEmail[] };

export function createSimulatedEmail(): SimulatedEmail {
  const outbox: OutgoingEmail[] = [];
  return {
    id: "simulated-email",
    outbox,
    send: (email) => {
      outbox.push(email);
      return Promise.resolve({ messageId: `sim-${outbox.length}` });
    },
  };
}
