import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { TEST_DATABASE_URL } from "../helpers/test-db";

vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);
vi.stubEnv("APP_URL", "http://localhost:3000");
vi.stubEnv("AUTH_SECRET", "integration-only-secret-integration-only");

const { uuidv7 } = await import("@/server/platform/db/ids");
const { runMigrations } = await import("@/server/platform/db/migrate");
const { withOwner } = await import("@/server/platform/db/with-owner");
const { chatTools } = await import("@/server/modules/chat/tools");
const { replyAfterDecision } = await import("@/server/modules/chat/approval-reply");
const { decideApproval } = await import("@/server/modules/approvals/service");
const { appendMessage, getConversation } = await import("@/server/modules/conversations/service");
const { recordRunSummary } = await import("@/server/modules/usage/service");

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const stranger = uuidv7();

const tasksTitled = (title: string) =>
  withOwner(sql, owner, (tx) => tx<{ id: string }[]>`select id from tasks where title = ${title}`);

/** One chat turn whose task call waits for approval, saved as the streamed reply would be. */
async function waitingTurn(title: string) {
  const conversationId = uuidv7();
  const runId = uuidv7();
  const ownerText = `Add a task to ${title.toLowerCase()}`;
  await withOwner(
    sql,
    owner,
    (tx) => tx`insert into conversations (id, user_id) values (${conversationId}, ${owner})`,
  );
  const messageId = await withOwner(sql, owner, (tx) =>
    appendMessage(tx, { userId: owner, conversationId, role: "user", content: ownerText }),
  );
  const tools = chatTools({ db: sql, userId: owner, runId, conversationId, messageId, ownerText });
  const { block, text } = await tools.run({ id: "c1", name: "tasks.create", arguments: { title } });
  await withOwner(sql, owner, async (tx) => {
    await appendMessage(tx, {
      ...{ userId: owner, conversationId, role: "assistant", content: text, tools: [block], runId },
    });
    await recordRunSummary(tx, {
      ...{ runId, userId: owner, conversationId, status: "completed", errorCode: null },
      ...{ model: null, latencyMs: 10 },
    });
  });
  return { conversationId, runId, block, text };
}

const conversation = (id: string) => withOwner(sql, owner, (tx) => getConversation(tx, id));

const decide = (id: string, decision: "approved" | "rejected") =>
  withOwner(sql, owner, (tx) => decideApproval(tx, { id, decision, now: new Date() }));

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, github] of [
    [owner, "9901"],
    [stranger, "9902"],
  ] as const) {
    await withOwner(
      sql,
      id,
      (tx) =>
        tx`insert into users (id, github_id, login) values (${id}, ${github}, ${`sim-${github}`})`,
    );
  }
  await withOwner(
    sql,
    owner,
    (tx) =>
      tx`insert into tool_permissions (id, user_id, tool_id, mode) values (${uuidv7()}, ${owner}, 'tasks.create', 'ask')`,
  );
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

describe("approvals in chat (CHAT-6)", () => {
  it("records a request for a call set to ask first and shows it as pending on the block", async () => {
    const { conversationId, runId, block, text } = await waitingTurn("Book the vet");
    const { status, approval, target } = block;
    expect(status).toBe("needs_approval");
    expect(target).toBe("Book the vet");
    expect(text).toBe("Waiting for your approval before creating the task.");
    // A reply that read no documents read nothing untrusted (security 4).
    expect(approval).toMatchObject({ state: "pending", risk: "medium", untrustedSources: [] });
    expect(await tasksTitled("Book the vet")).toHaveLength(0);
    const [run] = await withOwner(
      sql,
      owner,
      (tx) =>
        tx<
          { status: string; driver: string }[]
        >`select status, driver from agent_runs where id = ${runId}`,
    );
    expect(run).toEqual({ status: "completed", driver: "stream" });
    const { messages } = await conversation(conversationId);
    expect(messages.at(-1)?.tools[0]?.approval?.state).toBe("pending");
  });

  it("creates the task once after approval and answers in the chat from the stored record", async () => {
    const { conversationId, block } = await waitingTurn("Renew the passport");
    const approvalId = block.approval?.id ?? "";
    await decide(approvalId, "approved");
    const input = { userId: owner, approvalId, decision: "approved" as const };
    expect(await replyAfterDecision(sql, input)).toBe(true);
    expect(await tasksTitled("Renew the passport")).toHaveLength(1);
    const { messages } = await conversation(conversationId);
    expect(messages).toHaveLength(3);
    const [, waiting, followUp] = messages;
    expect(waiting?.tools[0]?.approval?.state).toBe("approved");
    const { role, content, tools } = followUp ?? {};
    expect(role).toBe("assistant");
    expect(content).toMatch(/^Added the task: "Renew the passport"/);
    expect(tools?.[0]).toMatchObject({ status: "succeeded", approval: null });
    // The approval was used: answering again makes no second task.
    await replyAfterDecision(sql, input);
    expect(await tasksTitled("Renew the passport")).toHaveLength(1);
  });

  it("says the task was not done after a rejection and creates nothing", async () => {
    const { conversationId, block } = await waitingTurn("Paint the fence");
    const approvalId = block.approval?.id ?? "";
    await decide(approvalId, "rejected");
    expect(await replyAfterDecision(sql, { userId: owner, approvalId, decision: "rejected" })).toBe(
      true,
    );
    expect(await tasksTitled("Paint the fence")).toHaveLength(0);
    const { messages } = await conversation(conversationId);
    expect(messages.at(-1)?.content).toBe(
      'Not done: you rejected creating the task "Paint the fence".',
    );
    expect(messages.at(-2)?.tools[0]?.approval?.state).toBe("rejected");
  });

  it("shows a request past its expiry as expired", async () => {
    const { conversationId, block } = await waitingTurn("Return the drill");
    await withOwner(
      sql,
      owner,
      (tx) =>
        tx`update approval_requests set expires_at = now() - interval '1 minute' where id = ${block.approval?.id ?? ""}`,
    );
    const { messages } = await conversation(conversationId);
    expect(messages.at(-1)?.tools[0]?.approval?.state).toBe("expired");
  });

  it("adds nothing for another owner's approval", async () => {
    const { conversationId, block } = await waitingTurn("Fix the tap");
    const approvalId = block.approval?.id ?? "";
    await decide(approvalId, "approved");
    const input = { userId: stranger, approvalId, decision: "approved" as const };
    expect(await replyAfterDecision(sql, input)).toBe(false);
    expect(await tasksTitled("Fix the tap")).toHaveLength(0);
    expect((await conversation(conversationId)).messages).toHaveLength(2);
  });
});
