"use client";
/**
 * Approval cards inside a reply (CHAT-6, design 04 section 4): a tool call that waits for the owner
 * shows the approval card under its block. Deciding here, or in the approvals sheet, records the
 * answer; the server then adds a follow-up reply, which the chat reloads on APPROVAL_DECIDED_EVENT. Approved, rejected
 * and expired requests show no card: the block and the follow-up say what happened. A decision that
 * could not be sent leaves the card ready to try again.
 * Public: ChatApprovals.
 */
import { useState } from "react";
import type { ToolBlock } from "@/contracts/chat";
import { ApprovalCard } from "@/components/ui/approval-card";
import { useDecision } from "@/features/approvals/use-decision";

type Waiting = { block: ToolBlock; approval: NonNullable<ToolBlock["approval"]> };

function waitingIn(blocks: readonly ToolBlock[]): Waiting[] {
  return blocks.flatMap((block) => {
    const { approval } = block;
    return approval?.state === "pending" ? [{ block, approval }] : [];
  });
}

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });

function WaitingCard({ waiting }: { waiting: Waiting }) {
  const { block, approval } = waiting;
  const { target } = block;
  const { id, risk, input, expiresAt, untrustedSources } = approval;
  const [isExpired, setIsExpired] = useState(false);
  const { pending, decide } = useDecision(id, (outcome) => {
    if (outcome === "gone") setIsExpired(true);
  });
  return (
    <ApprovalCard
      headingLevel={2}
      actionSentence={`Create the task “${target ?? "Untitled"}”`}
      requester={{ label: "this chat" }}
      risk={risk}
      input={input}
      untrustedSources={untrustedSources}
      expiresAt={timeFormat.format(new Date(expiresAt))}
      isExpired={isExpired}
      pending={pending}
      onApprove={() => {
        decide("approved");
      }}
      onReject={() => {
        decide("rejected");
      }}
    />
  );
}

export function ChatApprovals({ blocks }: { blocks: readonly ToolBlock[] }) {
  const waiting = waitingIn(blocks);
  if (waiting.length === 0) return null;
  return (
    <div className="mb-2 flex w-full max-w-[85%] flex-col gap-2">
      {waiting.map((item) => (
        <WaitingCard key={item.approval.id} waiting={item} />
      ))}
    </div>
  );
}
