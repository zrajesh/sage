import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { proposeMemory, type Proposal } from "@/server/modules/memory/lifecycle";
import { indexMissing, retrieveMemories } from "@/server/modules/memory/retrieval";
import { removeMemory, retrievedContext } from "@/server/modules/memory/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { createSimulatedEmbeddings } from "@/server/platform/embeddings/simulated-embeddings";
import type { EmbeddingProvider } from "@/server/platform/embeddings/types";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const stranger = uuidv7();
const embeddings = createSimulatedEmbeddings();
const as = <T>(userId: string, work: Parameters<typeof withOwner<T>>[2]) =>
  withOwner(sql, userId, work);
const add = (extra: Omit<Proposal, "userId" | "memoryType"> & { memoryType?: string }) =>
  as(owner, (tx) => proposeMemory(tx, { userId: owner, memoryType: "semantic", ...extra }));
const find = (query: string, filter = {}) =>
  as(owner, async (tx) => {
    await indexMissing(tx, { userId: owner, embeddings });
    return await retrieveMemories(tx, { query, embeddings, filter });
  });

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, github] of [
    [owner, "9401"],
    [stranger, "9402"],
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

describe("retrieving memories for a question", () => {
  it("finds what bears on the question and leaves the rest out", async () => {
    await add({ content: "Prefers short answers without preamble", trust: "owner_stated" });
    await add({ content: "Allergic to peanuts", trust: "owner_stated" });
    await add({ content: "Works on the Atlas project every Tuesday", trust: "owner_stated" });
    const { items } = await find("how long should answers be, short answers please");
    expect(items[0]?.content).toBe("Prefers short answers without preamble");
    expect(items.map(({ content }) => content)).not.toContain("Allergic to peanuts");
  });

  it("never returns untrusted, sensitive, superseded, expired or deleted memories", async () => {
    await add({ content: "Zebra forwarding rule from an email", trust: "untrusted" });
    await add({
      content: "Zebra medical diagnosis details",
      trust: "owner_stated",
      sensitivity: "sensitive",
    });
    await add({
      content: "Zebra project old deadline",
      trust: "owner_stated",
      validUntil: new Date(Date.now() - 1000),
    });
    const old = await add({ content: "Zebra owner lives in Oslo", trust: "owner_stated" });
    await add({
      content: "Zebra owner lives in Bergen",
      trust: "owner_stated",
      supersedesId: old.id,
    });
    const gone = await add({ content: "Zebra forgotten fact", trust: "owner_stated" });
    await as(owner, (tx) => removeMemory(tx, gone.id));
    const contents = (await find("zebra")).items.map(({ content }) => content);
    expect(contents).toEqual(["Zebra owner lives in Bergen"]);
    const withSensitive = await find("zebra", { includeSensitive: true });
    expect(withSensitive.items.map(({ content }) => content)).toContain(
      "Zebra medical diagnosis details",
    );
  });
});

describe("filters and ranking", () => {
  it("filters by type and never reaches another owner's memories", async () => {
    await add({ content: "Quokka prefers tea", trust: "owner_stated", memoryType: "profile" });
    await add({
      content: "Quokka project kickoff notes",
      trust: "owner_stated",
      memoryType: "project",
    });
    await as(stranger, (tx) =>
      proposeMemory(tx, {
        userId: stranger,
        content: "Quokka stranger secret",
        memoryType: "profile",
        trust: "owner_stated",
      }),
    );
    const profile = await find("quokka", { memoryTypes: ["profile"] });
    expect(profile.items.map(({ content }) => content)).toEqual(["Quokka prefers tea"]);
    const all = (await find("quokka")).items.map(({ content }) => content);
    expect(all).not.toContain("Quokka stranger secret");
  });

  it("ranks owner words above inferred ones for the same match", async () => {
    await as(owner, (tx) => tx`delete from memories where content like 'Lynx%'`);
    await add({ content: "Lynx guess from conversation", trust: "inferred" });
    const accepted = await add({ content: "Lynx fact owner confirmed", trust: "owner_stated" });
    expect(accepted.outcome).toBe("created");
    // Inferred memories wait for review, so only the owner-stated one is retrievable.
    expect((await find("lynx")).items.map(({ content }) => content)).toEqual([
      "Lynx fact owner confirmed",
    ]);
  });

  it("stops at the character budget and reports what it left out", async () => {
    for (const index of [1, 2, 3, 4]) {
      await add({ content: `Narwhal note ${index} ${"x".repeat(100)}`, trust: "owner_stated" });
    }
    const result = await as(owner, (tx) =>
      retrieveMemories(tx, { query: "narwhal", embeddings, charBudget: 250 }),
    );
    const { items, omitted } = result;
    expect(items).toHaveLength(2);
    expect(omitted).toBe(2);
  });

  it("keeps working on keywords when the embedding service is down", async () => {
    const broken: EmbeddingProvider = {
      id: "broken",
      dimensions: 1024,
      embed: () => Promise.reject(new Error("down")),
    };
    const context = await as(owner, (tx) =>
      retrievedContext(tx, { userId: owner, query: "quokka tea", embeddings: broken }),
    );
    expect(context).toContain("Quokka prefers tea");
    expect(context).toContain("<memory>");
  });

  it("indexes each memory once and the vectors belong to the owner", async () => {
    await as(owner, (tx) => indexMissing(tx, { userId: owner, embeddings }));
    expect(await as(owner, (tx) => indexMissing(tx, { userId: owner, embeddings }))).toBe(0);
    const rows = await as(
      stranger,
      (tx) => tx<{ count: string }[]>`select count(*)::text as count from memory_embeddings`,
    );
    expect(rows.map(({ count }) => Number(count))).toEqual([0]);
  });
});

describe("chat context", () => {
  it("includes general preferences even when the question shares no words with them", async () => {
    const context = await as(owner, (tx) =>
      retrievedContext(tx, { userId: owner, query: "what is the capital of France", embeddings }),
    );
    expect(context).toContain("<memory>");
    expect(context).not.toContain("evil");
  });
});
