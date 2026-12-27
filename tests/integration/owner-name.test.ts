import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ownerName } from "@/server/modules/access/profile";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const stranger = uuidv7();

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, github] of [
    [owner, "9501"],
    [stranger, "9502"],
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

const nameOf = (userId: string) => withOwner(sql, userId, (tx) => ownerName(tx));

describe("ownerName", () => {
  it("falls back to the sign-in login without a display name", async () => {
    expect(await nameOf(owner)).toBe("sim-9501");
    await withOwner(
      sql,
      owner,
      (tx) => tx`insert into user_profiles (user_id, display_name) values (${owner}, '   ')`,
    );
    expect(await nameOf(owner)).toBe("sim-9501");
  });

  it("uses the display name, and only the owner's own", async () => {
    await withOwner(
      sql,
      owner,
      (tx) => tx`update user_profiles set display_name = 'Synthetic Owner'`,
    );
    expect(await nameOf(owner)).toBe("Synthetic Owner");
    expect(await nameOf(stranger)).toBe("sim-9502");
  });

  it("is empty when no owner is set", async () => {
    const rows = await sql.begin((tx) => ownerName(tx));
    expect(rows).toBe("");
  });
});
