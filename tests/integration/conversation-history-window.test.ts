/**
 * Bounded history reads (audit B7): a reply, a handoff and a summary read the summary point and a
 * bounded window of messages, never the whole chat, while the sensitivity of a chat still counts
 * every message's citations. Real Postgres with row-level security. Synthetic data only.
 */
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readsSensitiveDocument } from "@/server/modules/chat/handoff";
import {
  appendMessage,
  chatHistory,
  citedDocumentIds,
  createConversation,
  getChatContext,
  lastTurns,
  storeSummary,
  summaryWork,
} from "@/server/modules/conversations/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { TEST_DATABASE_URL } from "../helpers/test-db";

vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const other = uuidv7();
const as = <T>(user: string, work: Parameters<typeof withOwner<T>>[2]) =>
  withOwner(sql, user, work);

type Cited = { number: number; chunkId: string; documentId: string; title: string; page: null };
const citation = (documentId: string): Cited => ({
  number: 1,
  chunkId: uuidv7(),
  documentId,
  title: "Synthetic notes",
  page: null,
});

/**
 * A chat with `pairs` owner messages ("Request n") each followed by a reply ("Reply n"), written in
 * one transaction. `citedAt` maps a reply number to the document it cites.
 */
async function longChat(pairs: number, citedAt: Record<number, string> = {}): Promise<string> {
  return await as(owner, async (tx) => {
    const conversationId = await createConversation(tx, {
      userId: owner,
      title: "",
      documentId: undefined,
    });
    for (let index = 1; index <= pairs; index += 1) {
      const request = `Request ${index} about the synthetic garden plan.`;
      await appendMessage(tx, { userId: owner, conversationId, role: "user", content: request });
      const cited = citedAt[index];
      await appendMessage(tx, {
        userId: owner,
        conversationId,
        role: "assistant",
        content: `Reply ${index}.`,
        citations: cited === undefined ? [] : [citation(cited)],
      });
    }
    return conversationId;
  });
}

async function addDocument(isSensitive: boolean): Promise<string> {
  const documentId = uuidv7();
  await as(
    owner,
    (tx) => tx`
      insert into documents (id, user_id, title, source, status, is_sensitive)
      values (${documentId}, ${owner}, 'Synthetic notes', 'upload', 'ready', ${isSensitive})`,
  );
  return documentId;
}

/** The id of the reply numbered `index` in a chat made by `longChat`. */
async function replyId(conversationId: string, index: number): Promise<string> {
  const rows = await as(
    owner,
    (tx) => tx<{ id: string }[]>`
      select id from conversation_messages
      where conversation_id = ${conversationId} and content = ${`Reply ${index}.`}`,
  );
  return rows[0]?.id ?? "";
}

/** The summary work for a chat that has some due. */
async function workOf(conversationId: string) {
  const work = await as(owner, (tx) => summaryWork(tx, conversationId));
  if (work === undefined) {
    throw new Error("expected summary work");
  }
  return work;
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  for (const [id, gid] of [
    [owner, "9811"],
    [other, "9812"],
  ] as const) {
    await as(
      id,
      (tx) => tx`insert into users (id, github_id, login) values (${id}, ${gid}, 'sim')`,
    );
  }
});
beforeEach(async () => {
  await as(owner, (tx) => tx`delete from conversations`);
  await as(owner, (tx) => tx`delete from documents`);
});
afterAll(async () => {
  for (const id of [owner, other]) {
    await as(id, (tx) => tx`delete from users where id = ${id}`);
  }
  await sql.end();
});

describe("bounded reply history", () => {
  it("reads the newest 30 messages and counts the rest as left out", async () => {
    const conversationId = await longChat(50);
    const { messages, leftOut } = await as(owner, (tx) => chatHistory(tx, conversationId));
    expect(messages.length).toBeLessThanOrEqual(30);
    expect(messages.at(-1)?.content).toBe("Reply 50.");
    expect(leftOut).toBe(100 - messages.length);
  });

  it("starts after the summary point and puts the summary first", async () => {
    const conversationId = await longChat(50);
    const throughMessageId = await replyId(conversationId, 40);
    await as(owner, (tx) =>
      storeSummary(tx, {
        userId: owner,
        conversationId,
        throughMessageId,
        messageCount: 80,
        content: "Synthetic summary of the first forty requests.",
      }),
    );
    const { messages, leftOut } = await as(owner, (tx) => chatHistory(tx, conversationId));
    expect(messages[0]?.content).toContain("Synthetic summary of the first forty requests.");
    expect(messages[1]?.content).toBe("Request 41 about the synthetic garden plan.");
    expect(messages).toHaveLength(21);
    expect(leftOut).toBe(0);
  });

  it("gives the owner's newest message and nothing for another owner's chat", async () => {
    const conversationId = await longChat(3);
    const context = await as(owner, (tx) => getChatContext(tx, conversationId));
    expect(context.lastOwnerMessage?.content).toBe("Request 3 about the synthetic garden plan.");
    await expect(as(other, (tx) => getChatContext(tx, conversationId))).rejects.toMatchObject({
      status: 404,
    });
    const { messages } = await as(other, (tx) => chatHistory(tx, conversationId));
    expect(messages).toEqual([]);
  });
});

describe("bounded summary and handoff reads", () => {
  it("summarizes the oldest uncovered messages, then continues after the stored point", async () => {
    const conversationId = await longChat(150);
    const first = await workOf(conversationId);
    const { previous, turns, throughMessageId, messageCount } = first;
    expect(previous).toBeUndefined();
    expect(turns[0]?.content).toBe("Request 1 about the synthetic garden plan.");
    expect(messageCount).toBe(turns.length);
    expect(turns.length).toBeLessThanOrEqual(100);
    await as(owner, (tx) =>
      storeSummary(tx, {
        userId: owner,
        conversationId,
        throughMessageId,
        messageCount,
        content: "Synthetic first summary.",
      }),
    );
    const {
      previous: before,
      turns: nextTurns,
      messageCount: nextCount,
    } = await workOf(conversationId);
    expect(before).toBe("Synthetic first summary.");
    expect(nextTurns[0]?.content).toBe(
      turns.length % 2 === 0
        ? `Request ${turns.length / 2 + 1} about the synthetic garden plan.`
        : `Reply ${(turns.length + 1) / 2}.`,
    );
    expect(nextCount).toBe(messageCount + nextTurns.length);
    expect(await as(other, (tx) => summaryWork(tx, conversationId))).toBeUndefined();
  });

  it("returns the last two turns with the latest reply's plan", async () => {
    const conversationId = await longChat(5);
    const { messages } = await as(owner, (tx) => lastTurns(tx, { conversationId, count: 2 }));
    expect(messages.map(({ content }) => content)).toEqual([
      "Request 5 about the synthetic garden plan.",
      "Reply 5.",
    ]);
    expect(messages[1]?.plan).toBeNull();
  });
});

describe("chat sensitivity over every message", () => {
  it("counts a sensitive citation far outside the history window", async () => {
    const plain = await addDocument(false);
    const sensitive = await addDocument(true);
    const conversationId = await longChat(60, { 1: sensitive, 2: plain, 59: plain });
    const cited = await as(owner, (tx) => citedDocumentIds(tx, conversationId));
    expect([...cited].sort()).toEqual([plain, sensitive].sort());
    const isSensitive = await as(owner, (tx) =>
      readsSensitiveDocument(tx, { id: conversationId, documentId: null }),
    );
    expect(isSensitive).toBe(true);
  });

  it("is not sensitive when only ordinary documents were cited", async () => {
    const plain = await addDocument(false);
    const conversationId = await longChat(4, { 1: plain });
    const isSensitive = await as(owner, (tx) =>
      readsSensitiveDocument(tx, { id: conversationId, documentId: null }),
    );
    expect(isSensitive).toBe(false);
  });
});
