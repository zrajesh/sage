/**
 * MCP concurrency (PRD MCP; ADR-060). A refresh running while the owner switches a tool off must not
 * switch it back on, and concurrent adds cannot pass the server cap.
 */
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { lockServer, setToolReview } from "@/server/modules/mcp/repository";
import {
  addMcpServer,
  enabledMcpTools,
  refreshMcpServer,
  reviewMcpTool,
  type McpDeps,
} from "@/server/modules/mcp/service";
import { createKeyring } from "@/server/platform/crypto/secret-box";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { createSimulatedMcp, SIMULATED_MCP_URL } from "@/server/platform/mcp/simulated-mcp";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 8 });
const owner = uuidv7();
const now = new Date("2026-03-10T08:00:00Z");
const keyring = createKeyring({ secret: "mcp-concurrency-key" });
const MAX_MCP_SERVERS = 20;

const deps = (): McpDeps => ({
  db: sql,
  userId: owner,
  client: createSimulatedMcp(),
  keyring,
  now: () => now,
});

const pause = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  await withOwner(
    sql,
    owner,
    (tx) => tx`insert into users (id, github_id, login) values (${owner}, '9701', 'sim-9701')`,
  );
});
beforeEach(async () => {
  await sql`truncate mcp_servers cascade`;
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

describe("MCP concurrency", () => {
  it("a refresh during the owner's switch-off leaves the tool off", async () => {
    const added = await addMcpServer(deps(), { name: "Notes", url: SIMULATED_MCP_URL });
    if (!("server" in added)) {
      throw new Error("server not added");
    }
    const { id: serverId, tools } = added.server;
    const fingerprint = tools.find(({ name }) => name === "search_notes")?.fingerprint ?? "";
    const review = { decision: "approve" as const, fingerprint, effect: "none" as const };
    await reviewMcpTool(deps(), { serverId, name: "search_notes", review });

    let refreshing: Promise<unknown> = Promise.resolve();
    await withOwner(sql, owner, async (tx) => {
      expect(await lockServer(tx, serverId)).toBe(true);
      refreshing = refreshMcpServer(deps(), serverId);
      await pause(200);
      await setToolReview(tx, { serverId, name: "search_notes", decision: "off" });
    });
    await refreshing;
    const enabled = await withOwner(sql, owner, enabledMcpTools);
    expect(enabled.map(({ name }) => name)).toEqual([]);
  });

  it("concurrent adds cannot pass the server cap", async () => {
    const client = createSimulatedMcp();
    const urls = Array.from({ length: MAX_MCP_SERVERS + 5 }, (_, index) => {
      const url = `https://mcp${String(index)}.example.test/notes`;
      client.setTools(url, []);
      return url;
    });
    const adds = urls.map((url, index) =>
      addMcpServer({ ...deps(), client }, { name: `Notes ${String(index)}`, url }),
    );
    const results = await Promise.all(adds);
    const count = await withOwner(
      sql,
      owner,
      (tx) => tx<{ count: number }[]>`select count(*)::int as count from mcp_servers`,
    );
    expect(count[0]?.count).toBeLessThanOrEqual(MAX_MCP_SERVERS);
    expect(results.some(({ status }) => status === "too_many")).toBe(true);
  });
});
