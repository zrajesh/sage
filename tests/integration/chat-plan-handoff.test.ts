/**
 * The plan card's "Run in background" (ADR-104): a background run carries out the latest reply's
 * plan. Real Postgres; the model is simulated at its port and records each request. Synthetic data.
 */
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  assertNoBackgroundAnswer,
  prepareHandoff,
  startPlanHandoff,
} from "@/server/modules/chat/handoff";
import {
  appendMessage,
  chatRunOf,
  createConversation,
  getConversation,
} from "@/server/modules/conversations/service";
import { createSimulatedEmbeddings } from "@/server/platform/embeddings/simulated-embeddings";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { dispatch, model } from "../helpers/chat-handoff-sim";
import { TEST_DATABASE_URL } from "../helpers/test-db";

vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);

const sql = postgres(TEST_DATABASE_URL, { max: 8 });
const owner = uuidv7();
const other = uuidv7();
const embeddings = createSimulatedEmbeddings();
const as = <T>(user: string, work: Parameters<typeof withOwner<T>>[2]) =>
  withOwner(sql, user, work);

async function chatWith(text: string): Promise<string> {
  return await as(owner, async (tx) => {
    const conversationId = await createConversation(tx, { userId: owner, title: "" });
    await appendMessage(tx, { userId: owner, conversationId, role: "user", content: text });
    return conversationId;
  });
}

const detail = (conversationId: string) =>
  as(owner, async (tx) => {
    const conversation = await getConversation(tx, conversationId);
    return { ...conversation, backgroundRun: await chatRunOf(tx, conversation) };
  });

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, gid] of [
    [owner, "9711"],
    [other, "9712"],
  ] as const) {
    await as(
      id,
      (tx) => tx`insert into users (id, github_id, login) values (${id}, ${gid}, 'sim')`,
    );
  }
});
beforeEach(async () => {
  await as(owner, (tx) => tx`delete from workflow_records`);
  await as(owner, (tx) => tx`delete from agent_runs`);
  await as(owner, (tx) => tx`delete from conversations`);
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

const PLAN = {
  steps: [
    { number: 1, title: "List the synthetic options", dependsOn: [], done: "Three options listed" },
    { number: 2, title: "Pick one", dependsOn: [1], done: "One option chosen" },
  ],
};

/** A chat whose latest reply carries a plan; returns the chat and the reply's id. */
async function chatWithPlan(text: string): Promise<{ conversationId: string; replyId: string }> {
  const conversationId = await chatWith(text);
  const replyId = await as(owner, (tx) =>
    appendMessage(tx, {
      userId: owner,
      conversationId,
      role: "assistant",
      content: "Here is a plan.",
      plan: PLAN,
    }),
  );
  return { conversationId, replyId };
}

const runPlan = async (user: string, conversationId: string, messageId: string) => {
  const prepared = await as(user, (tx) =>
    prepareHandoff(tx, { userId: user, conversationId, embeddings, forPlan: true }),
  );
  return await as(user, (tx) =>
    startPlanHandoff(tx, { userId: user, conversationId, prepared, messageId }),
  );
};

describe("plan card: run in background (ADR-104)", () => {
  it("carries out the latest plan in the background and saves the answer after it", async () => {
    const { conversationId, replyId } = await chatWithPlan("Plan the synthetic choice.");
    const { runId, isNew } = await runPlan(owner, conversationId, replyId);
    expect(isNew).toBe(true);
    expect((await detail(conversationId)).backgroundRun).toMatchObject({ id: runId });
    // While it runs, new messages wait, as for any handoff.
    await expect(
      as(owner, (tx) => assertNoBackgroundAnswer(tx, conversationId)),
    ).rejects.toMatchObject({ code: "background_answer_pending" });
    // Asking again returns the same run.
    expect(await runPlan(owner, conversationId, replyId)).toEqual({ runId, isNew: false });

    const { generate, requests } = model([
      {
        status: "ok",
        routeKey: "sim:standard",
        result: {
          text: "<plan>{}</plan>Both steps done.",
          toolCalls: [],
          usage: { inputTokens: 10, outputTokens: 5 },
          finishReason: "stop",
        },
      },
    ]);
    expect((await dispatch(sql, generate)).succeeded).toBe(1);
    const sent = requests[0]?.messages ?? [];
    expect(sent[0]?.content).toContain("<steps>\n1. List the synthetic options. Done when:");
    // The run answers the owner's message; the plan reply itself is not sent as history.
    expect(sent.at(-1)).toEqual({ role: "user", content: "Plan the synthetic choice." });
    expect(sent.some(({ content }) => content === "Here is a plan.")).toBe(false);
    const { messages, backgroundRun } = await detail(conversationId);
    expect(messages.map(({ role, content }) => [role, content])).toEqual([
      ["user", "Plan the synthetic choice."],
      ["assistant", "Here is a plan."],
      ["assistant", "Both steps done."],
    ]);
    expect(backgroundRun).toBeNull();
  });

  it("refuses an older plan, a reply without a plan, and another owner's chat", async () => {
    const { conversationId, replyId } = await chatWithPlan("Plan something synthetic.");
    await as(owner, (tx) =>
      appendMessage(tx, { userId: owner, conversationId, role: "user", content: "Never mind." }),
    );
    await expect(runPlan(owner, conversationId, replyId)).rejects.toMatchObject({
      code: "plan_not_latest",
    });
    const plain = await chatWith("Simple question.");
    const plainReply = await as(owner, (tx) =>
      appendMessage(tx, {
        userId: owner,
        conversationId: plain,
        role: "assistant",
        content: "Yes.",
      }),
    );
    await expect(runPlan(owner, plain, plainReply)).rejects.toMatchObject({
      code: "plan_not_latest",
    });
    const { conversationId: fresh, replyId: freshReply } = await chatWithPlan("Not yours.");
    await expect(runPlan(other, fresh, freshReply)).rejects.toMatchObject({
      status: 404,
    });
    expect(await as(owner, (tx) => tx`select id from agent_runs`)).toHaveLength(0);
  });

  it("can be started again after the run failed", async () => {
    const { conversationId, replyId } = await chatWithPlan("Plan a retry.");
    const { runId } = await runPlan(owner, conversationId, replyId);
    await as(owner, (tx) => tx`update agent_runs set status = 'failed' where id = ${runId}`);
    const { isNew, runId: againId } = await runPlan(owner, conversationId, replyId);
    expect(isNew).toBe(true);
    expect(againId).not.toBe(runId);
  });
});
