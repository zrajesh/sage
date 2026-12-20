"use client";
/**
 * Sending one approval decision from a card: the pressed button stays busy until the answer is in,
 * the outcome is told in a toast, and `onAnswered` runs once the server recorded it or no longer has
 * the request. A decision that was not recorded offers Try again in its toast, since that toast
 * stays and may cover the card's own buttons. Public: useDecision, decisionToast.
 */
import { useState } from "react";
import { type ToastInput, useToast } from "@/components/ui/toast";
import { sendDecision, type Decision, type DecisionOutcome } from "./api";

/** The toast for an outcome, in the same words wherever the owner decided. */
export function decisionToast(
  outcome: DecisionOutcome,
  decision: Decision,
  retry: () => void,
): ToastInput {
  if (outcome === "recorded") {
    return { tone: "success", title: decision === "approved" ? "Approved" : "Rejected" };
  }
  return outcome === "gone"
    ? { tone: "danger", title: "That request is no longer available" }
    : {
        tone: "danger",
        title: "Sage could not record your decision.",
        action: { label: "Try again", run: retry },
      };
}

export function useDecision(
  id: string,
  onAnswered: (outcome: Exclude<DecisionOutcome, "failed">) => Promise<void> | void,
) {
  const toast = useToast();
  const [pending, setPending] = useState<Decision | undefined>(undefined);
  const decide = (decision: Decision): void => {
    setPending(decision);
    void sendDecision(id, decision)
      .then(async (outcome) => {
        toast(
          decisionToast(outcome, decision, () => {
            decide(decision);
          }),
        );
        if (outcome !== "failed") await onAnswered(outcome);
      })
      .finally(() => {
        setPending(undefined);
      });
  };
  return { pending, decide };
}
