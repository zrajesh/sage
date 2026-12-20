/**
 * Chat handoff to a background run (design 04 section 5 quota waiting; ADR-053). Real Postgres; the
 * model is simulated at its port and records each request. Synthetic data only.
 */
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentPorts } from "@/server/agent/loop";
import {
  assertNoBackgroundAnswer,
  prepareHandoff,
  startChatHandoff,
} from "@/server/modules/chat/handoff";
import {
  appendMessage,
  chatRunOf,
  createConversation,
  getConversation,
  lockConversation,
  removeConversation,
} from "@/server/modules/conversations/service";
import { createSimulatedEmbeddings } from "@/server/platform/embeddings/simulated-embeddings";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { dispatch as dispatchWith, model } from "../helpers/chat-handoff-sim";
import { ANSWER, quotaUntil } from "../helpers/agent-run-sim";
import { TEST_DATABASE_URL } from "../helpers/test-db";

vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);

const sql = postgres(TEST_DATABASE_URL, { max: 8 });
const owner = uuidv7();
const other = uuidv7();
const embeddings = createSimulatedEmbeddings();
const as = <T>(user: string, work: Parameters<typeof withOwner<T>>[2]) =>
  withOwner(sql, user, work);

const dispatch = (generate: AgentPorts["generate"]) => dispatchWith(sql, generate);

async function chatWith(text: string, documentId?: string): Promise<string> {
  return await as(owner, async (tx) => {
    const conversationId = await createConversation(tx, { userId: owner, title: "", documentId });
    await appendMessage(tx, { userId: owner, conversationId, role: "user", content: text });
    return conversationId;
  });
}

const prepare = (user: string, conversationId: string) =>
  as(user, (tx) =>
    prepareHandoff(tx, { userId: user, conversationId, embeddings, forPlan: false }),
  );

const handoff = async (user: string, conversationId: string) => {
  const prepared = await prepare(user, conversationId);
  return await as(user, (tx) => startChatHandoff(tx, { userId: user, conversationId, prepared }));
};

const detail = (conversationId: string) =>
  as(owner, async (tx) => {
    const conversation = await getConversation(tx, conversationId);
    return { ...conversation, backgroundRun: await chatRunOf(tx, conversation) };
  });

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, gid] of [
    [owner, "9701"],
    [other, "9702"],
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
  await as(owner, (tx) => tx`delete from documents`);
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

describe("chat handoff to a background run", () => {
  it("answers the last message in the background and saves the answer to the chat", async () => {
    const conversationId = await chatWith("Compare the two synthetic plans.");
    const { runId, isNew } = await handoff(owner, conversationId);
    expect(isNew).toBe(true);
    expect((await detail(conversationId)).backgroundRun).toMatchObject({
      id: runId,
      status: "queued",
    });
    const { generate, requests } = model([ANSWER]);
    expect((await dispatch(generate)).succeeded).toBe(1);
    const { dataClass, messages: sent = [] } = requests[0] ?? {};
    expect(dataClass).toBe("personal");
    expect(sent.at(-1)).toEqual({
      role: "user",
      content: "Compare the two synthetic plans.",
    });
    const { messages, backgroundRun } = await detail(conversationId);
    expect(messages.map(({ role, content }) => [role, content])).toEqual([
      ["user", "Compare the two synthetic plans."],
      ["assistant", "Done."],
    ]);
    expect(backgroundRun).toBeNull();
    // Memory extraction is queued for the answered message, as for a streamed reply.
    const [{ id: ownerMessageId } = { id: "" }] = messages;
    const extraction = await as(
      owner,
      (tx) => tx`
        select input from workflow_records
        where kind = 'memory_extraction' and subject_id = ${ownerMessageId}`,
    );
    expect(extraction).toEqual([{ input: { conversationId, messageId: ownerMessageId } }]);
  });

  it("starts one run per unanswered message, even when asked twice at once", async () => {
    const conversationId = await chatWith("One run only.");
    const [first, second] = await Promise.all([
      handoff(owner, conversationId),
      handoff(owner, conversationId),
    ]);
    const { runId: firstId, isNew: isFirstNew } = first;
    const { runId: secondId, isNew: isSecondNew } = second;
    expect(firstId).toBe(secondId);
    expect([isFirstNew, isSecondNew].sort()).toEqual([false, true]);
    const runs = await as(owner, (tx) => tx`select id from agent_runs`);
    expect(runs).toHaveLength(1);
  });

  it("waits for quota and shows the time it resumes", async () => {
    const conversationId = await chatWith("Wait for a model.");
    await handoff(owner, conversationId);
    const resetAt = new Date(Date.now() + 60 * 60 * 1000);
    const { generate } = model([quotaUntil(resetAt)]);
    await dispatch(generate);
    const { backgroundRun, messages } = await detail(conversationId);
    expect(backgroundRun).toMatchObject({
      status: "awaiting_quota",
      resumeAt: resetAt.toISOString(),
    });
    expect(messages).toHaveLength(1);
  });
});

describe("chat handoff limits", () => {
  it("routes as sensitive when the chat reads a sensitive document", async () => {
    const documentId = uuidv7();
    await as(
      owner,
      (tx) => tx`
        insert into documents (id, user_id, title, source, status, is_sensitive)
        values (${documentId}, ${owner}, 'Synthetic chat export', 'upload', 'ready', true)`,
    );
    const conversationId = await chatWith("Summarise this export.", documentId);
    await handoff(owner, conversationId);
    const { generate, requests } = model([ANSWER]);
    await dispatch(generate);
    expect(requests[0]?.dataClass).toBe("sensitive");
  });

  it("refuses a chat whose last message already has a reply, and another owner's chat", async () => {
    const conversationId = await chatWith("Already answered.");
    await as(owner, (tx) =>
      appendMessage(tx, { userId: owner, conversationId, role: "assistant", content: "Yes." }),
    );
    await expect(handoff(owner, conversationId)).rejects.toMatchObject({
      code: "nothing_to_answer",
    });
    const open = await chatWith("Not yours.");
    await expect(handoff(other, open)).rejects.toMatchObject({ status: 404 });
  });

  it("refuses a message from another tab once a handoff holds the chat, writing nothing", async () => {
    const conversationId = await chatWith("Answer this in the background.");
    let commitHandoff: () => void = () => undefined;
    const isHeld = new Promise<void>((resolve) => {
      commitHandoff = resolve;
    });
    let isStarted: () => void = () => undefined;
    const started = new Promise<void>((resolve) => {
      isStarted = resolve;
    });
    // Tab 1 starts the handoff and holds its transaction open; tab 2 writes a message meanwhile.
    const prepared = await prepare(owner, conversationId);
    const tab1 = as(owner, async (tx) => {
      await startChatHandoff(tx, { userId: owner, conversationId, prepared });
      isStarted();
      await isHeld;
    });
    await started;
    const tab2 = as(owner, async (tx) => {
      await assertNoBackgroundAnswer(tx, conversationId);
      await appendMessage(tx, { userId: owner, conversationId, role: "user", content: "Late." });
    });
    commitHandoff();
    await tab1;
    await expect(tab2).rejects.toMatchObject({ code: "background_answer_pending" });
    const { messages } = await detail(conversationId);
    expect(messages.map(({ content }) => content)).toEqual(["Answer this in the background."]);
  });

  it("completes quietly when the chat was deleted meanwhile", async () => {
    const conversationId = await chatWith("Delete me before the answer.");
    const { runId } = await handoff(owner, conversationId);
    await as(owner, (tx) => removeConversation(tx, conversationId));
    const { generate } = model([ANSWER]);
    expect((await dispatch(generate)).succeeded).toBe(1);
    const rows = await as(owner, (tx) => tx`select status from agent_runs where id = ${runId}`);
    expect(rows[0]).toMatchObject({ status: "completed" });
  });
});

describe("chat handoff memory search outside the chat lock (audit B6)", () => {
  it("searches memory without waiting for the chat lock (audit B6)", async () => {
    const conversationId = await chatWith("Answer this while another tab holds the chat.");
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let isLocked: () => void = () => undefined;
    const locked = new Promise<void>((resolve) => {
      isLocked = resolve;
    });
    const holder = as(owner, async (tx) => {
      await lockConversation(tx, conversationId);
      isLocked();
      await held;
    });
    await locked;
    // Finishes while the other transaction still holds the lock.
    const prepared = await prepare(owner, conversationId);
    release();
    await holder;
    expect(prepared.query).toBe("Answer this while another tab holds the chat.");
  });

  it("refuses to start when the chat changed after memory was searched, starting nothing", async () => {
    const conversationId = await chatWith("First question.");
    const prepared = await prepare(owner, conversationId);
    await as(owner, (tx) =>
      appendMessage(tx, { userId: owner, conversationId, role: "user", content: "Second." }),
    );
    await expect(
      as(owner, (tx) => startChatHandoff(tx, { userId: owner, conversationId, prepared })),
    ).rejects.toMatchObject({ code: "chat_changed" });
    expect((await detail(conversationId)).backgroundRun).toBeNull();
  });
});

describe("chat handoff owner requests (ADR-089)", () => {
  it("lets the run propose only the acts the owner's last message asks for", async () => {
    const requested = async (conversationId: string) => {
      const { runId } = await handoff(owner, conversationId);
      const rows = await as(
        owner,
        (tx) => tx<{ tools: string[] }[]>`
          select state->'requestedTools' as tools from agent_runs where id = ${runId}`,
      );
      return rows[0]?.tools;
    };
    const asks = await chatWith("Fill in the sign-up form on events.example.test for me.");
    expect(await requested(asks)).toEqual(["browser.submit_form"]);
    // An earlier message or a reply asking for it does not count: only the owner's last message.
    const reads = await chatWith("Submit the feedback form.");
    // Separate transactions, as in the app: messages are ordered by their time.
    for (const [role, content] of [
      ["assistant", "Shall I sign you up?"],
      ["user", "Just summarise the page instead."],
    ] as const) {
      await as(owner, (tx) =>
        appendMessage(tx, { userId: owner, conversationId: reads, role, content }),
      );
    }
    expect(await requested(reads)).toEqual([]);
  });
});
