import { describe, expect, it } from "vitest";
import type { MailSummary } from "@/server/platform/gmail/types";
import { findNeedsReply } from "./needs-reply";

const NOW = new Date("2026-03-10T12:00:00Z");
const OWNER = "owner@example.test";

function mail(overrides: Partial<MailSummary> & { id: string; daysAgo: number }): MailSummary {
  const { id, daysAgo, ...rest } = overrides;
  return {
    id,
    threadId: `thread-${id}`,
    from: { name: "Dana", email: "dana@example.test" },
    to: [{ name: "Owner", email: OWNER }],
    subject: `Subject ${id}`,
    snippet: "Could you confirm?",
    sentAt: new Date(NOW.getTime() - daysAgo * 86_400_000).toISOString(),
    labels: ["INBOX"],
    isAutomated: false,
    ...rest,
  };
}

function ids(messages: MailSummary[]): string[] {
  return findNeedsReply({ messages, ownerEmail: OWNER, now: NOW }).map(
    ({ messageId }) => messageId,
  );
}

describe("findNeedsReply", () => {
  it("lists a recent inbox message from another person, with its waiting days", () => {
    const [item] = findNeedsReply({
      messages: [mail({ id: "a", daysAgo: 2.5 })],
      ownerEmail: OWNER,
      now: NOW,
    });
    expect(item).toMatchObject({ messageId: "a", threadId: "thread-a", waitingDays: 2 });
  });

  it("skips a thread the owner answered after the last incoming message", () => {
    const question = mail({ id: "q", daysAgo: 3, threadId: "t" });
    const answer = mail({
      id: "r",
      daysAgo: 2,
      threadId: "t",
      from: { name: "Owner", email: "Owner@Example.test" },
      labels: ["SENT"],
    });
    expect(ids([question, answer])).toEqual([]);
  });

  it("lists a thread again when the other person wrote after the owner's reply", () => {
    const answer = mail({
      id: "r",
      daysAgo: 3,
      threadId: "t",
      from: { name: "Owner", email: OWNER },
      labels: ["SENT"],
    });
    const followUp = mail({ id: "f", daysAgo: 1, threadId: "t" });
    expect(ids([answer, followUp])).toEqual(["f"]);
  });

  it("ignores automated senders, mailing lists and messages outside the inbox", () => {
    const messages = [
      mail({ id: "list", daysAgo: 1, isAutomated: true }),
      mail({ id: "bot", daysAgo: 1, from: { name: "Shop", email: "No-Reply@shop.example.test" } }),
      mail({ id: "note", daysAgo: 1, from: { name: "Bot", email: "notifications@x.example" } }),
      mail({ id: "archived", daysAgo: 1, labels: [] }),
    ];
    expect(ids(messages)).toEqual([]);
  });

  it("ignores messages older than the window and orders the rest longest waiting first", () => {
    const messages = [
      mail({ id: "new", daysAgo: 1 }),
      mail({ id: "old", daysAgo: 15 }),
      mail({ id: "edge", daysAgo: 14 }),
      mail({ id: "mid", daysAgo: 5 }),
    ];
    expect(ids(messages)).toEqual(["edge", "mid", "new"]);
  });
});
