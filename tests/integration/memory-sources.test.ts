import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { saveExtracted } from "@/server/modules/memory/extraction";
import { correctMemory, memoryWithHistory } from "@/server/modules/memory/explorer";
import { decideCandidate } from "@/server/modules/memory/lifecycle";
import { addMemory, reviewQueue } from "@/server/modules/memory/service";
import { finishOnboarding } from "@/server/modules/onboarding/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const stranger = uuidv7();
const as = <T>(userId: string, work: Parameters<typeof withOwner<T>>[2]) =>
  withOwner(sql, userId, work);

async function newConversation(): Promise<string> {
  const id = uuidv7();
  await as(owner, (tx) => tx`insert into conversations (id, user_id) values (${id}, ${owner})`);
  return id;
}

function extract(input: { text: string; content: string; conversationId: string }) {
  const { text, content, conversationId } = input;
  return as(owner, (tx) =>
    saveExtracted(tx, {
      userId: owner,
      text,
      origin: "owner",
      known: [],
      items: [{ content, memoryType: "semantic", sensitivity: "personal", statedByOwner: false }],
      source: { conversationId },
    }),
  );
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, github] of [
    [owner, "9701"],
    [stranger, "9702"],
  ] as const) {
    await as(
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

describe("memory sources", () => {
  it("shows the conversation excerpt on the review card, with secrets withheld", async () => {
    const conversationId = await newConversation();
    const text = "I think I prefer tea in the afternoon. My api key is sk-abcdefghijklmnop1234 btw";
    const [outcome] = await extract({
      text,
      content: "Prefers tea in the afternoon",
      conversationId,
    });
    const { outcome: kind, id: candidateId } = outcome ?? {};
    expect(kind).toBe("needs_review");
    const queue = await as(owner, (tx) => reviewQueue(tx));
    const card = queue.find(({ id }) => id === candidateId);
    expect(card?.source).toMatchObject({ kind: "conversation", conversationId });
    expect(card?.source?.excerpt).toContain("prefer tea in the afternoon");
    expect(card?.source?.excerpt).toContain("[withheld]");
    expect(card?.source?.excerpt).not.toContain("sk-abcdefghijklmnop1234");
  });

  it("keeps sources through accept and correction, and lists them in history", async () => {
    const conversationId = await newConversation();
    const [outcome] = await extract({
      text: "I usually cycle to work on Fridays",
      content: "Cycles to work on Fridays",
      conversationId,
    });
    const id = outcome?.id ?? "";
    await as(owner, (tx) => decideCandidate(tx, { id, decision: "accept" }));
    const newId = await as(owner, (tx) =>
      correctMemory(tx, { userId: owner, id, content: "Cycles to work on Fridays and Mondays" }),
    );
    const history = await as(owner, (tx) => memoryWithHistory(tx, newId));
    expect(history.sources.map(({ kind }) => kind)).toEqual(["conversation", "correction"]);
    expect(history.sources[0]?.excerpt).toBe("I usually cycle to work on Fridays");
  });

  it("records owner entries and onboarding answers, and hides sources from other owners", async () => {
    const typed = (
      await as(owner, (tx) =>
        addMemory(tx, { userId: owner, content: "Owns a grey bicycle", memoryType: "profile" }),
      )
    ).id;
    expect((await as(owner, (tx) => memoryWithHistory(tx, typed))).sources).toMatchObject([
      { kind: "owner_entry", excerpt: null, conversationId: null },
    ]);
    await as(owner, (tx) =>
      finishOnboarding(tx, {
        userId: owner,
        displayName: "Sam",
        timeZone: "Asia/Kolkata",
        memories: [{ content: "Works on a small design team", memoryType: "profile" }],
      }),
    );
    const kinds = await as(owner, (tx) => tx<{ kind: string }[]>`select kind from memory_sources`);
    expect(kinds.map(({ kind }) => kind)).toContain("onboarding");
    expect(await as(stranger, (tx) => tx`select id from memory_sources`)).toHaveLength(0);
  });

  it("removes a conversation's excerpts when the conversation is deleted, but keeps the memory", async () => {
    const conversationId = await newConversation();
    const [outcome] = await extract({
      text: "Reading about tide pools lately",
      content: "Reads about tide pools",
      conversationId,
    });
    await as(owner, (tx) => tx`delete from conversations where id = ${conversationId}`);
    const card = (await as(owner, (tx) => reviewQueue(tx))).find(({ id }) => id === outcome?.id);
    expect(card).toMatchObject({ content: "Reads about tide pools", source: null });
  });
});

describe("memory source lifetime and ownership", () => {
  it("removes an excerpt when its message is removed (edit and resend)", async () => {
    const conversationId = await newConversation();
    const messageId = uuidv7();
    await as(
      owner,
      (tx) => tx`insert into conversation_messages (id, user_id, conversation_id, role, content)
        values (${messageId}, ${owner}, ${conversationId}, 'user', 'I swim on Tuesdays')`,
    );
    const [outcome] = await as(owner, (tx) =>
      saveExtracted(tx, {
        userId: owner,
        text: "I swim on Tuesdays",
        origin: "owner",
        known: [],
        items: [
          {
            content: "Swims on Tuesdays",
            memoryType: "semantic",
            sensitivity: "personal",
            statedByOwner: false,
          },
        ],
        source: { conversationId, messageId },
      }),
    );
    await as(owner, (tx) => tx`delete from conversation_messages where id = ${messageId}`);
    const card = (await as(owner, (tx) => reviewQueue(tx))).find(({ id }) => id === outcome?.id);
    expect(card).toMatchObject({ content: "Swims on Tuesdays", source: null });
  });

  it("refuses a source that points at another owner's conversation", async () => {
    const conversationId = await newConversation();
    const theirs = (
      await as(stranger, (tx) =>
        addMemory(tx, { userId: stranger, content: "Stranger fact here", memoryType: "semantic" }),
      )
    ).id;
    await expect(
      as(
        stranger,
        (tx) => tx`insert into memory_sources (id, user_id, memory_id, kind, conversation_id)
          values (${uuidv7()}, ${stranger}, ${theirs}, 'conversation', ${conversationId})`,
      ),
    ).rejects.toMatchObject({ code: "23503" });
  });

  it("deleting a memory removes its sources", async () => {
    const id = (
      await as(owner, (tx) =>
        addMemory(tx, { userId: owner, content: "Short-lived fact", memoryType: "semantic" }),
      )
    ).id;
    await as(owner, (tx) => tx`delete from memories where id = ${id}`);
    expect(
      await as(owner, (tx) => tx`select id from memory_sources where memory_id = ${id}`),
    ).toHaveLength(0);
  });
});
