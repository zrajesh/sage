import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as z from "zod/mini";
import { TEST_DATABASE_URL } from "../helpers/test-db";

vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);
vi.stubEnv("APP_URL", "http://localhost:3000");
vi.stubEnv("AUTH_SECRET", "integration-only-secret-integration-only");

const { uuidv7 } = await import("@/server/platform/db/ids");
const { runMigrations } = await import("@/server/platform/db/migrate");
const { withOwner } = await import("@/server/platform/db/with-owner");
const { route } = await import("@/server/platform/http/handler");
const { getChatToolsResponse, setChatToolModeResponse } =
  await import("@/server/modules/chat/tool-catalog");
const { chatTools } = await import("@/server/modules/chat/tools");
const { appendMessage } = await import("@/server/modules/conversations/service");
const { toolSwitchListSchema } = await import("@/contracts/browser");

const APP_URL = "http://localhost:3000";
const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const stranger = uuidv7();
const errorBody = z.object({ error: z.object({ code: z.string() }) });

async function list(userId = owner) {
  const request = new Request(`${APP_URL}/api/v1/settings/chat-tools`);
  const response = await route(() => getChatToolsResponse({ userId }))(request);
  return toolSwitchListSchema.parse(await response.json()).tools;
}

async function setMode(input: { mode: string; toolId?: string; origin?: string }) {
  const { mode, toolId = "tasks.create", origin = APP_URL } = input;
  const request = new Request(`${APP_URL}/api/v1/settings/chat-tools/${toolId}`, {
    method: "PUT",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({ mode }),
  });
  const response = await route((r) =>
    setChatToolModeResponse({ request: r, userId: owner, toolId }),
  )(request);
  const { status } = response;
  const body: unknown = await response.json();
  return { status, body };
}

/** One chat turn in which the owner asks for a task and the reply calls the tool. */
async function askForTask(title: string) {
  const conversationId = uuidv7();
  const ownerText = `Add a task to ${title.toLowerCase()}`;
  await withOwner(
    sql,
    owner,
    (tx) => tx`insert into conversations (id, user_id) values (${conversationId}, ${owner})`,
  );
  const messageId = await withOwner(sql, owner, (tx) =>
    appendMessage(tx, { userId: owner, conversationId, role: "user", content: ownerText }),
  );
  const tools = chatTools({
    ...{ db: sql, userId: owner, runId: uuidv7(), conversationId, messageId, ownerText },
  });
  const { block } = await tools.run({ id: "c1", name: "tasks.create", arguments: { title } });
  return block.status;
}

const tasksTitled = (title: string) =>
  withOwner(sql, owner, (tx) => tx<{ id: string }[]>`select id from tasks where title = ${title}`);

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, github] of [
    [owner, "9951"],
    [stranger, "9952"],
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

describe("chat tool switches in Settings (ADR-130)", () => {
  it("lists the task tool as automatic by default and allowed to run automatically", async () => {
    const tools = await list();
    expect(tools.map(({ id, mode, canAllow }) => ({ id, mode, canAllow }))).toEqual([
      { id: "tasks.create", mode: "allow", canAllow: true },
    ]);
  });

  it("ask every time makes the next task from chat wait for approval, and the change is audited", async () => {
    const { status, body } = await setMode({ mode: "ask" });
    expect(status).toBe(200);
    expect(body).toMatchObject({ tool: { id: "tasks.create", mode: "ask" } });
    expect(await askForTask("Water the ferns")).toBe("needs_approval");
    expect(await tasksTitled("Water the ferns")).toHaveLength(0);
    const audits = await withOwner(
      sql,
      owner,
      (tx) =>
        tx<{ details: { mode: string } }[]>`
          select details from audit_logs
          where action = 'tool.permission_changed' and target = 'tasks.create'`,
    );
    expect(audits.map(({ details }) => details.mode)).toEqual(["ask"]);
  });

  it("off means a reply never creates a task; automatic creates it again", async () => {
    await setMode({ mode: "off" });
    expect(await askForTask("Sort the shed")).toBe("refused");
    expect(await tasksTitled("Sort the shed")).toHaveLength(0);
    await setMode({ mode: "allow" });
    expect(await askForTask("Sort the shed")).toBe("succeeded");
    expect(await tasksTitled("Sort the shed")).toHaveLength(1);
  });

  it("changes only the owner's own setting", async () => {
    await setMode({ mode: "ask" });
    const [mine] = await list();
    const [theirs] = await list(stranger);
    expect(mine?.mode).toBe("ask");
    expect(theirs?.mode).toBe("allow");
  });

  it("refuses an unknown tool, an unknown mode and another site's request", async () => {
    const unknown = await setMode({ mode: "off", toolId: "sandbox.run_code" });
    expect(unknown.status).toBe(404);
    const invalid = await setMode({ mode: "sometimes" });
    expect(invalid.status).toBe(400);
    const { status, body } = await setMode({ mode: "allow", origin: "https://elsewhere.example" });
    expect(status).toBe(403);
    expect(errorBody.parse(body).error.code).toBe("forbidden");
    const [tool] = await list();
    expect(tool?.mode).toBe("ask");
  });
});
