import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  correctMemory,
  expireMemory,
  exploreMemories,
  memoryWithHistory,
} from "@/server/modules/memory/explorer";
import { proposeMemory } from "@/server/modules/memory/lifecycle";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const stranger = uuidv7();
const as = <T>(userId: string, work: Parameters<typeof withOwner<T>>[2]) =>
  withOwner(sql, userId, work);
const add = (content: string, extra: { memoryType?: string; sensitivity?: "sensitive" } = {}) =>
  as(owner, (tx) =>
    proposeMemory(tx, {
      userId: owner,
      content,
      memoryType: "semantic",
      trust: "owner_stated",
      ...extra,
    }),
  );

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, github] of [
    [owner, "9501"],
    [stranger, "9502"],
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

describe("memory explorer", () => {
  it("filters by type and text, treats percent signs literally, and shows sensitive memories to the owner", async () => {
    await add("Likes 100% oat milk", { memoryType: "profile" });
    await add("Uses Postgres for projects", { memoryType: "project" });
    await add("Has a private health condition", { sensitivity: "sensitive" });
    const profile = await as(owner, (tx) => exploreMemories(tx, { memoryType: "profile" }));
    expect(profile.map(({ content }) => content)).toEqual(["Likes 100% oat milk"]);
    const percent = await as(owner, (tx) => exploreMemories(tx, { text: "100%" }));
    expect(percent).toHaveLength(1);
    const wildcard = await as(owner, (tx) => exploreMemories(tx, { text: "%" }));
    expect(wildcard).toHaveLength(1);
    const all = await as(owner, (tx) => exploreMemories(tx, {}));
    expect(all.map(({ sensitivity }) => sensitivity)).toContain("sensitive");
    expect(await as(stranger, (tx) => exploreMemories(tx, {}))).toEqual([]);
  });

  it("filters by trust and lists expired memories only when asked", async () => {
    await add("Drinks coffee black");
    const seen = await as(owner, (tx) =>
      proposeMemory(tx, {
        userId: owner,
        content: "Seems to prefer mornings",
        memoryType: "semantic",
        trust: "observed",
      }),
    );
    const gone = await add("Works at the old studio");
    await as(owner, (tx) => expireMemory(tx, gone.id));
    const contents = async (filter: Parameters<typeof exploreMemories>[1]) =>
      (await as(owner, (tx) => exploreMemories(tx, filter))).map(({ content }) => content);
    const observed = await contents({ trust: "observed" });
    expect(observed).toEqual(["Seems to prefer mornings"]);
    expect(seen.outcome).toBe("created");
    expect(await contents({})).not.toContain("Works at the old studio");
    expect(await contents({ status: "expired" })).toEqual(["Works at the old studio"]);
    expect(await contents({ status: "expired", trust: "observed" })).toEqual([]);
    expect(await as(stranger, (tx) => exploreMemories(tx, { status: "expired" }))).toEqual([]);
  });

  it("a correction makes a new version, keeps the old one in history and drops it from the list", async () => {
    const first = await add("Lives in Oslo", { memoryType: "profile" });
    const newId = await as(owner, (tx) =>
      correctMemory(tx, { userId: owner, id: first.id, content: "Lives in Bergen" }),
    );
    const listed = (await as(owner, (tx) => exploreMemories(tx, {}))).map(({ content }) => content);
    expect(listed).toContain("Lives in Bergen");
    expect(listed).not.toContain("Lives in Oslo");
    const { item, versions } = await as(owner, (tx) => memoryWithHistory(tx, first.id));
    expect(item.id).toBe(newId);
    expect(versions.map(({ content, status }) => `${content}:${status}`)).toEqual([
      "Lives in Oslo:superseded",
      "Lives in Bergen:active",
    ]);
  });

  it("refuses to correct into a duplicate, and cannot touch another owner's memory", async () => {
    const mine = await add("Prefers dark mode");
    await add("Prefers light tea");
    await expect(
      as(owner, (tx) =>
        correctMemory(tx, { userId: owner, id: mine.id, content: "Prefers light tea" }),
      ),
    ).rejects.toThrow();
    await expect(
      as(stranger, (tx) =>
        correctMemory(tx, { userId: stranger, id: mine.id, content: "Hijacked" }),
      ),
    ).rejects.toThrow();
  });

  it("marking a memory expired removes it from the list and from use", async () => {
    const made = await add("Temporary parking spot A12");
    await as(owner, (tx) => expireMemory(tx, made.id));
    const listed = (await as(owner, (tx) => exploreMemories(tx, {}))).map(({ content }) => content);
    expect(listed).not.toContain("Temporary parking spot A12");
    await expect(as(owner, (tx) => expireMemory(tx, made.id))).rejects.toThrow();
  });
});
