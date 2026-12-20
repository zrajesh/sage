import * as z from "zod/mini";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  appendMessage,
  createConversation,
  getConversation,
  listConversationPage,
  removeConversation,
  removeFromMessage,
  updateConversation,
} from "@/server/modules/conversations/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const stranger = uuidv7();
const page = { limit: 25, position: undefined };

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, github] of [
    [owner, "9001"],
    [stranger, "9002"],
  ] as const) {
    await withOwner(
      sql,
      id,
      (tx) =>
        tx`insert into users (id, github_id, login) values (${id}, ${github}, ${`sim-${github}`})`,
    );
  }
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

const as = <T>(userId: string, work: Parameters<typeof withOwner<T>>[2]) =>
  withOwner(sql, userId, work);
const list = (
  userId: string,
  { isArchived = false, search }: { isArchived?: boolean; search?: string } = {},
) => as(userId, (tx) => listConversationPage(tx, { page, isArchived, search }));

const change = (userId: string, id: string) => ({ userId, id, now: new Date() });

describe("conversations", () => {
  it("names an untitled chat from the first message and lists a preview", async () => {
    const id = await as(owner, (tx) => createConversation(tx, { userId: owner, title: undefined }));
    await as(owner, (tx) =>
      appendMessage(tx, {
        userId: owner,
        conversationId: id,
        role: "user",
        content: "Plan my week please",
      }),
    );
    await as(owner, (tx) =>
      appendMessage(tx, {
        userId: owner,
        conversationId: id,
        role: "assistant",
        content: "Here is a plan.",
      }),
    );
    const detail = await as(owner, (tx) => getConversation(tx, id));
    const { title, messages } = detail;
    expect(title).toBe("Plan my week please");
    expect(messages.map(({ role }) => role)).toEqual(["user", "assistant"]);
    const { items } = await list(owner);
    expect(items[0]).toMatchObject({ id, preview: "Here is a plan.", isArchived: false });
  });

  it("searches titles and message text, treating wildcards as text", async () => {
    const id = await as(owner, (tx) => createConversation(tx, { userId: owner, title: "Budget" }));
    await as(owner, (tx) =>
      appendMessage(tx, {
        userId: owner,
        conversationId: id,
        role: "user",
        content: "save 100% of it",
      }),
    );
    expect((await list(owner, { search: "budget" })).items).toHaveLength(1);
    expect((await list(owner, { search: "100%" })).items).toHaveLength(1);
    expect((await list(owner, { search: "%" })).items).toHaveLength(1);
    expect((await list(owner, { search: "zzz" })).items).toHaveLength(0);
  });

  it("renames, archives and restores", async () => {
    const id = await as(owner, (tx) => createConversation(tx, { userId: owner, title: "Old" }));
    await as(owner, (tx) =>
      updateConversation(tx, { ...change(owner, id), title: "New", isArchived: true }),
    );
    expect((await list(owner)).items.find((item) => item.id === id)).toBeUndefined();
    const archived = (await list(owner, { isArchived: true })).items;
    expect(archived.find((item) => item.id === id)?.title).toBe("New");
    await as(owner, (tx) => updateConversation(tx, { ...change(owner, id), isArchived: false }));
    expect((await list(owner)).items.some((item) => item.id === id)).toBe(true);
  });

  it("pages with a cursor", async () => {
    for (let index = 0; index < 3; index += 1) {
      await as(owner, (tx) => createConversation(tx, { userId: owner, title: `Page ${index}` }));
    }
    const first = await as(owner, (tx) =>
      listConversationPage(tx, {
        page: { limit: 2, position: undefined },
        isArchived: false,
        search: "Page",
      }),
    );
    const { items, nextCursor } = first;
    expect(items).toHaveLength(2);
    expect(nextCursor).not.toBeNull();
  });
});

const cursorSchema = z.record(z.string(), z.union([z.string(), z.number()]));

describe("conversation paging", () => {
  it("rejects a malformed cursor with a 400, not a 500", async () => {
    const bad = [
      { updatedAt: "not a date", id: "x" },
      { updatedAt: "2026-01-01T00:00:00Z", id: 5 },
    ];
    for (const position of bad) {
      await expect(
        as(owner, (tx) =>
          listConversationPage(tx, {
            page: { limit: 2, position },
            isArchived: false,
            search: undefined,
          }),
        ),
      ).rejects.toMatchObject({ status: 400, code: "invalid_input" });
    }
  });

  it("pages without gaps or repeats when many conversations share a millisecond", async () => {
    const created: string[] = [];
    for (let index = 0; index < 6; index += 1) {
      created.push(
        await as(owner, (tx) => createConversation(tx, { userId: owner, title: `Tie ${index}` })),
      );
    }
    const seen: string[] = [];
    let position: Record<string, string | number> | undefined;
    for (let guard = 0; guard < 10; guard += 1) {
      const page = await as(owner, (tx) =>
        listConversationPage(tx, {
          page: { limit: 2, position },
          isArchived: false,
          search: "Tie ",
        }),
      );
      const { items, nextCursor } = page;
      seen.push(...items.map((item) => item.id));
      if (nextCursor === null) {
        break;
      }
      position = cursorSchema.parse(JSON.parse(Buffer.from(nextCursor, "base64url").toString()));
    }
    expect(new Set(seen).size).toBe(seen.length);
    expect([...seen].sort()).toEqual([...created].sort());
  });
});

describe("conversation ownership", () => {
  it("deletes with messages, and hides everything from another owner", async () => {
    const id = await as(owner, (tx) => createConversation(tx, { userId: owner, title: "Private" }));
    await as(owner, (tx) =>
      appendMessage(tx, {
        userId: owner,
        conversationId: id,
        role: "user",
        content: "secret plans",
      }),
    );
    await expect(as(stranger, (tx) => getConversation(tx, id))).rejects.toMatchObject({
      status: 404,
    });
    await expect(
      as(stranger, (tx) =>
        updateConversation(tx, { ...change(stranger, id), title: "x", isPinned: true }),
      ),
    ).rejects.toMatchObject({ status: 404 });
    await expect(as(stranger, (tx) => removeConversation(tx, id))).rejects.toMatchObject({
      status: 404,
    });
    expect((await list(stranger, { search: "secret" })).items).toHaveLength(0);
    await as(owner, (tx) => removeConversation(tx, id));
    const left =
      await sql`select count(*)::int as n from conversation_messages where conversation_id = ${id}`;
    expect(left[0]?.n).toBe(0);
  });

  it("edit and resend removes the owner message and everything after it, only for the owner", async () => {
    const id = await as(owner, (tx) => createConversation(tx, { userId: owner, title: undefined }));
    const add = (role: "user" | "assistant", content: string) =>
      as(owner, (tx) => appendMessage(tx, { userId: owner, conversationId: id, role, content }));
    await add("user", "first");
    await add("assistant", "reply one");
    const second = await add("user", "second");
    await add("assistant", "reply two");
    await expect(
      as(stranger, (tx) => removeFromMessage(tx, { conversationId: id, messageId: second })),
    ).rejects.toThrow();
    await as(owner, (tx) => removeFromMessage(tx, { conversationId: id, messageId: second }));
    const { messages } = await as(owner, (tx) => getConversation(tx, id));
    expect(messages.map(({ content }) => content)).toEqual(["first", "reply one"]);
  });

  it("stores a reply's citations and returns them with the history", async () => {
    const id = await as(owner, (tx) => createConversation(tx, { userId: owner, title: undefined }));
    const citation = {
      number: 1,
      chunkId: uuidv7(),
      documentId: uuidv7(),
      title: "Orchard plan",
      page: 3,
    };
    await as(owner, (tx) =>
      appendMessage(tx, { userId: owner, conversationId: id, role: "user", content: "pump?" }),
    );
    await as(owner, (tx) =>
      appendMessage(tx, {
        userId: owner,
        conversationId: id,
        role: "assistant",
        content: "Tuesdays [1].",
        citations: [citation],
      }),
    );
    const { messages } = await as(owner, (tx) => getConversation(tx, id));
    expect(messages.map(({ citations }) => citations)).toEqual([[], [citation]]);
  });
});

describe("reply usage", () => {
  it("shows the model and quota a reply's run used, only to its owner (CHAT-10)", async () => {
    const id = await as(owner, (tx) => createConversation(tx, { userId: owner, title: undefined }));
    const runId = uuidv7();
    await as(owner, (tx) =>
      appendMessage(tx, { userId: owner, conversationId: id, role: "user", content: "hi" }),
    );
    await as(owner, (tx) =>
      appendMessage(tx, {
        userId: owner,
        conversationId: id,
        role: "assistant",
        content: "Hello.",
        runId,
      }),
    );
    // An older reply without a run shows no usage.
    await as(owner, (tx) =>
      appendMessage(tx, { userId: owner, conversationId: id, role: "assistant", content: "Old." }),
    );
    // Two model steps on one route and a later one on another (a background answer).
    await as(owner, async (tx) => {
      const usage = [
        ["groq-large", 800, 200, "2026-12-12T10:00:00Z"],
        ["groq-large", 900, 100, "2026-12-12T10:00:01Z"],
        ["cloudflare", 400, 100, "2026-12-12T10:00:02Z"],
      ] as const;
      for (const [route, input, output, at] of usage) {
        await tx`insert into usage_records (id, user_id, run_id, route_key, tier, input_tokens, output_tokens, created_at)
          values (${uuidv7()}, ${owner}, ${runId}, ${route}, 'standard', ${input}, ${output}, ${at})`;
      }
    });
    const { messages } = await as(owner, (tx) => getConversation(tx, id));
    expect(messages.map(({ usage }) => usage)).toEqual([
      null,
      // 2,000 of 200,000 tokens is 1 %, 500 of 100,000 is 0.5 %.
      { models: ["openai/gpt-oss-120b", "glm-4.7-flash"], tokens: 2500, quotaPercent: 1.5 },
      null,
    ]);
    // Row-level security: another owner's usage rows for the same run id are never counted.
    await as(
      stranger,
      (tx) =>
        tx`insert into usage_records (id, user_id, run_id, route_key, tier, input_tokens, output_tokens)
        values (${uuidv7()}, ${stranger}, ${runId}, 'groq-large', 'standard', 100000, 0)`,
    );
    const again = await as(owner, (tx) => getConversation(tx, id));
    expect(again.messages[1]?.usage?.tokens).toBe(2500);
  });
});

describe("reply plans", () => {
  it("keeps a reply's plan and reads a damaged stored plan as none (AGT-3)", async () => {
    const id = await as(owner, (tx) => createConversation(tx, { userId: owner, title: "Move" }));
    const plan = {
      steps: [
        { number: 1, title: "Book movers", dependsOn: [], done: "A date is confirmed" },
        { number: 2, title: "Change the address", dependsOn: [1], done: "The bank has it" },
      ],
    };
    const base = { userId: owner, conversationId: id, role: "assistant" as const };
    const kept = await as(owner, (tx) => appendMessage(tx, { ...base, content: "Start.", plan }));
    const damaged = await as(owner, (tx) => appendMessage(tx, { ...base, content: "Again." }));
    await as(
      owner,
      (tx) =>
        tx`update conversation_messages set plan = '{"steps":"no"}'::jsonb where id = ${damaged}`,
    );
    const { messages } = await as(owner, (tx) => getConversation(tx, id));
    expect(messages.map(({ id: messageId, plan: stored }) => [messageId, stored])).toEqual([
      [kept, plan],
      [damaged, null],
    ]);
  });
});
