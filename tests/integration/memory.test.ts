import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  addMemory,
  listMemories,
  memoryContext,
  removeMemory,
} from "@/server/modules/memory/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const stranger = uuidv7();
const as = <T>(userId: string, work: Parameters<typeof withOwner<T>>[2]) =>
  withOwner(sql, userId, work);

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, github] of [
    [owner, "9101"],
    [stranger, "9102"],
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

describe("memory", () => {
  it("stores an owner-stated memory, lists it and puts it in the context as data", async () => {
    const id = (
      await as(owner, (tx) =>
        addMemory(tx, { userId: owner, content: "I prefer short answers", memoryType: "profile" }),
      )
    ).id;
    const items = await as(owner, (tx) => listMemories(tx));
    expect(items).toMatchObject([{ id, trust: "owner_stated", memoryType: "profile" }]);
    const context = await as(owner, (tx) => memoryContext(tx));
    expect(context).toContain("<memory>");
    expect(context).toContain("I prefer short answers");
  });

  it("never retrieves a deleted memory", async () => {
    const id = (
      await as(owner, (tx) =>
        addMemory(tx, { userId: owner, content: "Forget this one", memoryType: "semantic" }),
      )
    ).id;
    await as(owner, (tx) => removeMemory(tx, id));
    expect(await as(owner, (tx) => memoryContext(tx))).not.toContain("Forget this one");
    await expect(as(owner, (tx) => removeMemory(tx, id))).rejects.toMatchObject({ status: 404 });
  });

  it("keeps untrusted, sensitive and expired memories out of lists and context", async () => {
    await as(owner, async (tx) => {
      await tx`insert into memories (id, user_id, content, memory_type, trust)
        values (${uuidv7()}, ${owner}, 'untrusted note', 'semantic', 'untrusted')`;
      await tx`insert into memories (id, user_id, content, memory_type, trust, sensitivity)
        values (${uuidv7()}, ${owner}, 'sensitive note', 'semantic', 'owner_stated', 'sensitive')`;
      await tx`insert into memories (id, user_id, content, memory_type, trust, valid_until)
        values (${uuidv7()}, ${owner}, 'old note', 'semantic', 'owner_stated', now() - interval '1 day')`;
    });
    const context = await as(owner, (tx) => memoryContext(tx));
    for (const hidden of ["untrusted note", "sensitive note", "old note"]) {
      expect(context).not.toContain(hidden);
    }
  });

  it("hides one owner's memories from another and refuses cross-owner delete", async () => {
    const id = (
      await as(owner, (tx) =>
        addMemory(tx, { userId: owner, content: "Private fact", memoryType: "semantic" }),
      )
    ).id;
    expect(await as(stranger, (tx) => listMemories(tx))).toEqual([]);
    await expect(as(stranger, (tx) => removeMemory(tx, id))).rejects.toMatchObject({ status: 404 });
    expect(await as(stranger, (tx) => memoryContext(tx))).toBe("");
  });
});
