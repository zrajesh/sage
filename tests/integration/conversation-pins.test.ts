import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createConversation,
  getConversation,
  listConversationPage,
  updateConversation,
} from "@/server/modules/conversations/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const page = { limit: 25, position: undefined };

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, github] of [[owner, "9101"]] as const) {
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

describe("conversation pins", () => {
  it("pins up to five chats, lists them apart and unpins on archive", async () => {
    await as(owner, (tx) => tx`delete from conversations`);
    const ids: string[] = [];
    for (let index = 0; index < 6; index += 1) {
      ids.push(
        await as(owner, (tx) => createConversation(tx, { userId: owner, title: `Pin ${index}` })),
      );
    }
    const pin = (id: string, isPinned = true) =>
      as(owner, (tx) =>
        updateConversation(tx, {
          userId: owner,
          id,
          title: undefined,
          isArchived: undefined,
          isPinned,
          now: new Date(),
        }),
      );
    for (const id of ids.slice(0, 5)) await pin(id);
    // Pinning a pinned chat again is not a sixth pin.
    await pin(ids[0] ?? "");
    await expect(pin(ids[5] ?? "")).rejects.toMatchObject({ status: 409, code: "pin_limit" });
    const { pinned, items } = await list(owner);
    expect(pinned.map(({ id }) => id)).toEqual(ids.slice(0, 5));
    expect(pinned.every(({ isPinned }) => isPinned)).toBe(true);
    expect(items.map(({ id }) => id)).toEqual([ids[5]]);
    // A search lists every match, pinned ones flagged, with nothing apart.
    const searched = await list(owner, { search: "Pin" });
    expect(searched).toMatchObject({ pinned: [] });
    expect(searched.items.filter(({ isPinned }) => isPinned)).toHaveLength(5);
    // Archiving unpins, which frees a place; an archived chat cannot be pinned.
    await as(owner, (tx) =>
      updateConversation(tx, {
        userId: owner,
        id: ids[0] ?? "",
        title: undefined,
        isArchived: true,
        now: new Date(),
      }),
    );
    expect((await as(owner, (tx) => getConversation(tx, ids[0] ?? ""))).isPinned).toBe(false);
    await expect(pin(ids[0] ?? "")).rejects.toMatchObject({ status: 409, code: "archived" });
    await pin(ids[5] ?? "");
    await pin(ids[1] ?? "", false);
    const after = await list(owner);
    expect(after).toMatchObject({
      pinned: [...ids.slice(2, 5), ids[5]].map((id) => ({ id })),
      items: [{ id: ids[1] }],
    });
  });

  it("counts two pins at once one at a time", async () => {
    await as(owner, (tx) => tx`delete from conversations`);
    const ids: string[] = [];
    for (let index = 0; index < 6; index += 1) {
      ids.push(
        await as(owner, (tx) => createConversation(tx, { userId: owner, title: `Race ${index}` })),
      );
    }
    const pin = (id: string) =>
      as(owner, (tx) =>
        updateConversation(tx, {
          userId: owner,
          id,
          title: undefined,
          isArchived: undefined,
          isPinned: true,
          now: new Date(),
        }),
      );
    for (const id of ids.slice(0, 4)) await pin(id);
    const results = await Promise.allSettled([pin(ids[4] ?? ""), pin(ids[5] ?? "")]);
    expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
    expect((await list(owner)).pinned).toHaveLength(5);
  });
});
