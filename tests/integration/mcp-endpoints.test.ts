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
const {
  addMcpServerResponse,
  listMcpServersResponse,
  refreshMcpServerResponse,
  removeMcpServerResponse,
  reviewMcpToolResponse,
} = await import("@/server/modules/mcp/endpoints");
const { SIMULATED_MCP_URL } = await import("@/server/platform/mcp/simulated-mcp");

const APP_URL = "http://localhost:3000";
const SERVERS = "/api/v1/integrations/mcp/servers";
const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const stranger = uuidv7();

const toolSchema = z.object({
  name: z.string(),
  fingerprint: z.string(),
  reviewState: z.string(),
  isEnabled: z.boolean(),
});
const serverSchema = z.object({ id: z.string(), tools: z.array(toolSchema) });
const serverBody = z.object({ server: serverSchema });
const listBody = z.object({ servers: z.array(serverSchema) });
const errorBody = z.object({ error: z.object({ code: z.string() }) });

type Handler = (input: { request: Request; userId: string }) => Promise<Response>;

function request(path: string, init: { method: string; body?: unknown; origin?: string }) {
  const { method, body, origin = APP_URL } = init;
  return new Request(`${APP_URL}${path}`, {
    method,
    headers: { origin, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

/** Status and parsed body (an empty object for a 204). */
async function call(handler: Handler, input: { request: Request; userId?: string }) {
  const { request: incoming, userId = owner } = input;
  const response = await route((r) => handler({ request: r, userId }))(incoming);
  const { status } = response;
  const text = await response.text();
  const body: unknown = text === "" ? {} : JSON.parse(text);
  return { status, body };
}

async function errorCode(handler: Handler, input: { request: Request; userId?: string }) {
  const { status, body } = await call(handler, input);
  const { error } = errorBody.parse(body);
  return { status, code: error.code };
}

const addRequest = (body: unknown) => request(SERVERS, { method: "POST", body });

async function addNotes() {
  const { status, body } = await call(addMcpServerResponse, {
    request: addRequest({ name: "Shared notes", url: SIMULATED_MCP_URL }),
  });
  expect(status).toBe(201);
  return serverBody.parse(body).server;
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, githubId] of [
    [owner, "9601"],
    [stranger, "9602"],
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
  await sql`truncate mcp_servers cascade`;
  await sql`delete from rate_limit_buckets`;
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

describe("adding MCP servers through the API", () => {
  it("adds a server with its tools off and lists it without the credential", async () => {
    const { id, tools } = await addNotes();
    expect(tools.map(({ isEnabled }) => isEnabled)).toEqual([false, false]);

    const { status, body } = await call(listMcpServersResponse, {
      request: request(SERVERS, { method: "GET" }),
    });
    expect(status).toBe(200);
    expect(JSON.stringify(body)).not.toContain('credential":"');
    expect(listBody.parse(body).servers.map((server) => server.id)).toEqual([id]);
  });

  it("answers an unreachable server, a refused credential and a duplicate clearly", async () => {
    const missing = { name: "Nowhere", url: "https://mcp.example.test/missing" };
    expect(await errorCode(addMcpServerResponse, { request: addRequest(missing) })).toEqual({
      status: 422,
      code: "mcp_unreachable",
    });
    const secured = { name: "Secured", url: "https://mcp.example.test/secured", credential: "x" };
    expect(await errorCode(addMcpServerResponse, { request: addRequest(secured) })).toEqual({
      status: 422,
      code: "mcp_credential_refused",
    });
    await addNotes();
    const again = { name: "Again", url: SIMULATED_MCP_URL };
    expect(await errorCode(addMcpServerResponse, { request: addRequest(again) })).toEqual({
      status: 409,
      code: "mcp_duplicate",
    });
  });

  it.each([
    "http://mcp.example.test/notes",
    "https://localhost/mcp",
    "https://a:b@mcp.example.test/",
  ])("refuses %s before reaching it", async (url) => {
    const result = await errorCode(addMcpServerResponse, {
      request: addRequest({ name: "Bad", url }),
    });
    expect(result).toEqual({ status: 400, code: "invalid_input" });
  });
});

describe("reviewing and removing MCP servers through the API", () => {
  it("approves the exact version shown and refuses a stale fingerprint", async () => {
    const { id: serverId, tools } = await addNotes();
    const [tool] = tools;
    const { name = "", fingerprint = "" } = tool ?? {};
    const review = (body: unknown) => ({
      request: request(`${SERVERS}/${serverId}/tools/${name}`, { method: "PUT", body }),
    });
    const handler: Handler = (input) => reviewMcpToolResponse({ ...input, serverId, name });

    const stale = { decision: "approve", fingerprint: "0".repeat(64), effect: "none" };
    expect(await errorCode(handler, review(stale))).toEqual({
      status: 409,
      code: "mcp_tool_changed",
    });
    const { status, body } = await call(
      handler,
      review({ decision: "approve", fingerprint, effect: "none" }),
    );
    expect(status).toBe(200);
    const updated = serverBody.parse(body).server.tools.find((row) => row.name === name);
    expect(updated).toMatchObject({ reviewState: "approved", isEnabled: true });
  });

  it("keeps one owner's servers from another and refuses cross-origin writes", async () => {
    const { id: serverId } = await addNotes();
    const handler: Handler = (input) => removeMcpServerResponse({ ...input, serverId });
    const remove = async (userId: string, origin?: string) => {
      const path = `${SERVERS}/${serverId}`;
      const init = origin === undefined ? { method: "DELETE" } : { method: "DELETE", origin };
      const { status } = await call(handler, { request: request(path, init), userId });
      return status;
    };

    expect(await remove(stranger)).toBe(404);
    expect(await remove(owner, "https://evil.example")).toBe(403);
    expect(await remove(owner)).toBe(204);
    expect(await remove(owner)).toBe(404);
  });

  it("checks a server again and treats a malformed server id as not found", async () => {
    const { id } = await addNotes();
    const refresh = async (serverId: string) => {
      const handler: Handler = (input) => refreshMcpServerResponse({ ...input, serverId });
      const path = `${SERVERS}/${serverId}/refresh`;
      const { status } = await call(handler, { request: request(path, { method: "POST" }) });
      return status;
    };

    expect(await refresh(id)).toBe(200);
    expect(await refresh("not-a-uuid")).toBe(404);
  });
});
