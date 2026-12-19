import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as z from "zod/mini";
import { TEST_DATABASE_URL } from "../helpers/test-db";

vi.stubEnv("DATABASE_URL", TEST_DATABASE_URL);
vi.stubEnv("APP_URL", "http://localhost:3000");
vi.stubEnv("AUTH_SECRET", "integration-only-secret-integration-only");

const { uuidv7 } = await import("@/server/platform/db/ids");
const { runMigrations } = await import("@/server/platform/db/migrate");
const { withOwner } = await import("@/server/platform/db/with-owner");
const { route } = await import("@/server/platform/http/handler");
const { manageIntegrationResponse, setToolPermissionResponse } =
  await import("@/server/modules/integrations/endpoints");
const { integrationManageSchema } = await import("@/contracts/integrations");

const APP_URL = "http://localhost:3000";
const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const stranger = uuidv7();
const errorBody = z.object({ error: z.object({ code: z.string() }) });

async function manage(provider: string, userId = owner) {
  const request = new Request(`${APP_URL}/api/v1/integrations/${provider}/manage`);
  const response = await route((r) => manageIntegrationResponse({ request: r, userId, provider }))(
    request,
  );
  const { status } = response;
  const body: unknown = await response.json();
  return { status, body };
}

async function setMode(input: {
  toolId: string;
  mode: string;
  provider?: string;
  userId?: string;
}) {
  const { toolId, mode, provider = "google", userId = owner } = input;
  const request = new Request(`${APP_URL}/api/v1/integrations/${provider}/tools/${toolId}`, {
    method: "PUT",
    headers: { origin: APP_URL, "content-type": "application/json" },
    body: JSON.stringify({ mode }),
  });
  const response = await route((r) =>
    setToolPermissionResponse({ request: r, userId, provider, toolId }),
  )(request);
  const { status } = response;
  const body: unknown = await response.json();
  return { status, body };
}

async function modesOf(userId = owner) {
  const { body } = await manage("google", userId);
  const { tools } = integrationManageSchema.parse(body);
  return new Map(tools.map(({ id, mode }) => [id, mode]));
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, githubId] of [
    [owner, "9701"],
    [stranger, "9702"],
  ] as const) {
    await withOwner(
      sql,
      id,
      (tx) =>
        tx`insert into users (id, github_id, login) values (${id}, ${githubId}, ${`sim-${githubId}`})`,
    );
  }
});
beforeEach(async () => {
  await sql`truncate tool_permissions`;
  await sql`delete from rate_limit_buckets`;
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

describe("tool permissions in the Manage sheet", () => {
  it("lists each tool with the mode its risk gives by default", async () => {
    const { status, body } = await manage("google");
    expect(status).toBe(200);
    const { tools } = integrationManageSchema.parse(body);
    expect(tools.find(({ id }) => id === "gmail.search")).toMatchObject({
      mode: "allow",
      canAllow: true,
    });
    expect(tools.find(({ id }) => id === "gmail.send")).toMatchObject({
      mode: "ask",
      canAllow: false,
    });
  });

  it("switches a tool off and back, and audits each change in the history", async () => {
    expect((await setMode({ toolId: "gmail.search", mode: "off" })).status).toBe(200);
    expect((await modesOf()).get("gmail.search")).toBe("off");
    expect((await setMode({ toolId: "gmail.search", mode: "allow" })).status).toBe(200);
    expect((await modesOf()).get("gmail.search")).toBe("allow");

    const { history } = integrationManageSchema.parse((await manage("google")).body);
    expect(history.filter(({ action }) => action === "tool.permission_changed")).toHaveLength(2);
  });

  it("never lets a sending or acting tool run automatically", async () => {
    for (const toolId of ["gmail.send", "calendar.create_event"]) {
      const { status, body } = await setMode({ toolId, mode: "allow" });
      expect(status).toBe(409);
      expect(errorBody.parse(body).error.code).toBe("tool_always_asks");
    }
    expect((await modesOf()).get("gmail.send")).toBe("ask");
    expect((await setMode({ toolId: "gmail.send", mode: "off" })).status).toBe(200);
  });

  it("keeps each owner's permissions apart and refuses unknown tools and providers", async () => {
    await setMode({ toolId: "gmail.search", mode: "off" });
    expect((await modesOf(stranger)).get("gmail.search")).toBe("allow");
    expect((await setMode({ toolId: "github.read_file", mode: "off" })).status).toBe(404);
    expect((await setMode({ toolId: "gmail.search", mode: "sometimes" })).status).toBe(400);
    expect((await manage("dropbox")).status).toBe(404);
  });
});
