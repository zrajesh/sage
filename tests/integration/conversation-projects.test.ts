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
const other = uuidv7();
const page = { limit: 25, position: undefined };

const as = <T>(userId: string, work: Parameters<typeof withOwner<T>>[2]) =>
  withOwner(sql, userId, work);

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, github] of [
    [owner, "9201"],
    [other, "9202"],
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

const addProject = async (userId: string, name: string) => {
  const id = uuidv7();
  await as(
    userId,
    (tx) => tx`insert into projects (id, user_id, name) values (${id}, ${userId}, ${name})`,
  );
  return id;
};

const move = (userId: string, id: string, projectId: string | null) =>
  as(userId, (tx) => updateConversation(tx, { userId, id, projectId, now: new Date() }));

const summaryOf = async (userId: string, id: string) => {
  const { items } = await as(userId, (tx) =>
    listConversationPage(tx, { page, isArchived: false, search: undefined }),
  );
  return items.find((item) => item.id === id);
};

describe("conversation projects", () => {
  it("moves a chat to a project, shows the project, and takes it out again", async () => {
    const projectId = await addProject(owner, "Garden plan");
    const id = await as(owner, (tx) => createConversation(tx, { userId: owner, title: "Beds" }));
    expect((await summaryOf(owner, id))?.project).toBeNull();

    await move(owner, id, projectId);
    expect((await summaryOf(owner, id))?.project).toEqual({ id: projectId, name: "Garden plan" });
    const detail = await as(owner, (tx) => getConversation(tx, id));
    expect(detail.project).toEqual({ id: projectId, name: "Garden plan" });
    // A rename keeps the project; only an explicit null takes the chat out of it.
    await as(owner, (tx) =>
      updateConversation(tx, { userId: owner, id, title: "Raised beds", now: new Date() }),
    );
    expect((await summaryOf(owner, id))?.project?.id).toBe(projectId);

    await move(owner, id, null);
    expect((await summaryOf(owner, id))?.project).toBeNull();
  });

  it("refuses another owner's project or an unknown one", async () => {
    const theirs = await addProject(other, "Their project");
    const id = await as(owner, (tx) => createConversation(tx, { userId: owner, title: "Mine" }));
    await expect(move(owner, id, theirs)).rejects.toMatchObject({ status: 400 });
    await expect(move(owner, id, uuidv7())).rejects.toMatchObject({ status: 400 });
    // Even written past the service, the composite foreign key refuses another owner's project.
    await expect(
      as(owner, (tx) => tx`update conversations set project_id = ${theirs} where id = ${id}`),
    ).rejects.toThrow(/conversations_project_fk/);
    expect((await summaryOf(owner, id))?.project).toBeNull();
    // To the other owner, the owner's chat does not exist.
    await expect(move(other, id, theirs)).rejects.toMatchObject({ status: 404 });
  });

  it("keeps the chat when its project is deleted", async () => {
    const projectId = await addProject(owner, "Short lived");
    const id = await as(owner, (tx) => createConversation(tx, { userId: owner, title: "Stays" }));
    await move(owner, id, projectId);
    await as(owner, (tx) => tx`delete from projects where id = ${projectId}`);
    const { title, project } = (await summaryOf(owner, id)) ?? {};
    expect(title).toBe("Stays");
    expect(project).toBeNull();
  });
});
