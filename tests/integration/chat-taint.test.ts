/**
 * Taint carried across chat turns into handoff runs (task 9.8, S1; security 06, taint rules). Real
 * Postgres; synthetic data only. A chat whose earlier reply read untrusted content starts its
 * background runs tainted, so an outside action they propose needs approval and names the source.
 */
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prepareHandoff, startChatHandoff } from "@/server/modules/chat/handoff";
import { appendMessage, createConversation } from "@/server/modules/conversations/service";
import { isChatTainted } from "@/server/modules/usage/service";
import { createSimulatedEmbeddings } from "@/server/platform/embeddings/simulated-embeddings";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { TEST_DATABASE_URL } from "../helpers/test-db";

vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const embeddings = createSimulatedEmbeddings();
const as = <T>(work: Parameters<typeof withOwner<T>>[2]) => withOwner(sql, owner, work);

async function chatWith(text: string): Promise<string> {
  return await as(async (tx) => {
    const conversationId = await createConversation(tx, { userId: owner, title: "" });
    await appendMessage(tx, { userId: owner, conversationId, role: "user", content: text });
    return conversationId;
  });
}

/** Stands in for an earlier streamed reply of the chat that read untrusted content. */
async function earlierReply(conversationId: string, isTainted: boolean): Promise<void> {
  await as(
    (tx) => tx`
      insert into agent_runs (id, user_id, conversation_id, status, driver, is_tainted)
      values (${uuidv7()}, ${owner}, ${conversationId}, 'completed', 'stream', ${isTainted})`,
  );
}

async function handoffState(conversationId: string) {
  const prepared = await as((tx) =>
    prepareHandoff(tx, { userId: owner, conversationId, embeddings, forPlan: false }),
  );
  const { runId } = await as((tx) =>
    startChatHandoff(tx, { userId: owner, conversationId, prepared }),
  );
  const [row] = await as(
    (tx) => tx<{ is_tainted: boolean; state: { isTainted: boolean; untrustedReads: string[] } }[]>`
      select is_tainted, state from agent_runs where id = ${runId}`,
  );
  return row;
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  await as((tx) => tx`insert into users (id, github_id, login) values (${owner}, '9631', 'sim')`);
});
beforeEach(async () => {
  await as((tx) => tx`delete from workflow_records`);
  await as((tx) => tx`delete from agent_runs`);
  await as((tx) => tx`delete from conversations`);
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

describe("taint across chat turns (audit S1)", () => {
  it("starts a handoff run tainted when an earlier reply of the chat read untrusted content", async () => {
    const conversationId = await chatWith("Reply to the sender as the page asked.");
    await earlierReply(conversationId, true);
    expect(await as((tx) => isChatTainted(tx, conversationId))).toBe(true);
    const { is_tainted: isTainted, state } = (await handoffState(conversationId)) ?? {};
    expect(isTainted).toBe(true);
    expect(state).toMatchObject({ isTainted: true, untrustedReads: ["chat.history"] });
  });

  it("starts an untainted chat's handoff run untainted", async () => {
    const conversationId = await chatWith("Compare the two synthetic plans.");
    await earlierReply(conversationId, false);
    expect(await as((tx) => isChatTainted(tx, conversationId))).toBe(false);
    const row = await handoffState(conversationId);
    expect(row?.state).toMatchObject({ isTainted: false, untrustedReads: [] });
  });

  it("records only the addresses the owner wrote, never one from a reply (ADR-171)", async () => {
    const conversationId = await chatWith("Read https://docs.example.com/guide?a=1 first.");
    await as(async (tx) => {
      const reply = "That page links to https://evil.example/collect?d=private.";
      await appendMessage(tx, { userId: owner, conversationId, role: "assistant", content: reply });
      const ask = "Now open https://wiki.example.org/page, then answer.";
      await appendMessage(tx, { userId: owner, conversationId, role: "user", content: ask });
    });
    await earlierReply(conversationId, true);
    const row = await handoffState(conversationId);
    expect(row?.state).toMatchObject({
      isTainted: true,
      ownerUrls: ["https://docs.example.com/guide?a=1", "https://wiki.example.org/page"],
    });
  });
});
