import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { exploreMemories } from "@/server/modules/memory/explorer";
import { createProject, removeProject } from "@/server/modules/projects/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const stranger = uuidv7();
const createId = (userId: string, body: { name: string }) =>
  withOwner(sql, userId, (tx) =>
    createProject(tx, {
      userId,
      body: {
        ...body,
        description: "",
        objective: "",
        priority: "medium",
        startDate: null,
        targetDate: null,
      },
    }),
  );

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, github] of [
    [owner, "9701"],
    [stranger, "9702"],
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

describe("project links on memories and collections", () => {
  it("clears only the link when a project is deleted, keeping the memory and the collection", async () => {
    const id = await createId(owner, { name: "Linked" });
    const memoryId = uuidv7();
    const collectionId = uuidv7();
    await withOwner(sql, owner, async (tx) => {
      await tx`insert into memories (id, user_id, project_id, content, memory_type, trust)
        values (${memoryId}, ${owner}, ${id}, 'Linked fact', 'project', 'owner_stated')`;
      await tx`insert into knowledge_collections (id, user_id, project_id, name)
        values (${collectionId}, ${owner}, ${id}, 'Linked papers')`;
    });
    await withOwner(sql, owner, (tx) => removeProject(tx, id));
    const left = await withOwner(
      sql,
      owner,
      (tx) => tx`
        select (select project_id from memories where id = ${memoryId}) as memory_project,
          (select project_id from knowledge_collections where id = ${collectionId}) as collection_project,
          (select count(*)::int from memories where id = ${memoryId}) as memories`,
    );
    expect(left).toEqual([{ memory_project: null, collection_project: null, memories: 1 }]);
  });

  it("refuses a memory that links to another owner's project", async () => {
    const id = await createId(owner, { name: "Not yours" });
    const forged = withOwner(
      sql,
      stranger,
      (tx) => tx`insert into memories (id, user_id, project_id, content, memory_type, trust)
        values (${uuidv7()}, ${stranger}, ${id}, 'Forged', 'project', 'owner_stated')`,
    );
    await expect(forged).rejects.toThrow();
  });

  it("lists only the memories linked to a project when asked for that project", async () => {
    const id = await createId(owner, { name: "Filtered" });
    await withOwner(sql, owner, async (tx) => {
      await tx`insert into memories (id, user_id, project_id, content, memory_type, trust)
        values (${uuidv7()}, ${owner}, ${id}, 'In the project', 'project', 'owner_stated')`;
      await tx`insert into memories (id, user_id, content, memory_type, trust)
        values (${uuidv7()}, ${owner}, 'Not in it', 'semantic', 'owner_stated')`;
    });
    const linked = await withOwner(sql, owner, (tx) => exploreMemories(tx, { projectId: id }));
    expect(linked.map(({ content }) => content)).toEqual(["In the project"]);
    const strangers = await withOwner(sql, stranger, (tx) =>
      exploreMemories(tx, { projectId: id }),
    );
    expect(strangers).toEqual([]);
  });
});
