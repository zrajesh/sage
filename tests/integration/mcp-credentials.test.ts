import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  addMcpServer,
  enabledMcpTools,
  listMcpServers,
  refreshMcpServer,
  reviewMcpTool,
  type McpDeps,
} from "@/server/modules/mcp/service";
import { loadMcpTools, mcpToolId } from "@/server/modules/mcp/tools";
import {
  createRegistry,
  createToolExecutor,
  memoryWriteLedger,
} from "@/server/modules/tools/service";
import { createKeyring } from "@/server/platform/crypto/secret-box";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { createSimulatedMcp } from "@/server/platform/mcp/simulated-mcp";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const now = new Date("2026-03-10T08:00:00Z");
const client = createSimulatedMcp();
const deps: McpDeps = {
  db: sql,
  userId: owner,
  client,
  keyring: createKeyring({ secret: "mcp-test-key" }),
  now: () => now,
};
const otherKey = createKeyring({ secret: "a-different-key" });

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await withOwner(
    sql,
    owner,
    (tx) => tx`insert into users (id, github_id, login) values (${owner}, '9511', 'sim-9511')`,
  );
});
afterAll(async () => {
  await withOwner(sql, owner, (tx) => tx`delete from users where id = ${owner}`);
  await sql.end();
});

async function addApprovedServer(): Promise<{ serverId: string; toolName: string }> {
  const added = await addMcpServer(deps, {
    name: "Secured",
    url: "https://mcp.example.test/secured",
    credential: "sim-mcp-token",
  });
  if (added.status !== "ok") {
    throw new Error(`could not add the secured server: ${added.status}`);
  }
  const { server } = added;
  const { tools, id: serverId } = server;
  const [tool] = tools;
  if (tool === undefined) {
    throw new Error("expected the secured server to offer a tool");
  }
  const { name: toolName, fingerprint } = tool;
  await reviewMcpTool(deps, {
    serverId,
    name: toolName,
    review: { decision: "approve", fingerprint, effect: "none" },
  });
  return { serverId, toolName };
}

describe("an MCP credential that can no longer be opened (B12)", () => {
  it("fails its tools, then marks the server and refuses discovery", async () => {
    const { serverId, toolName } = await addApprovedServer();
    const tools = await loadMcpTools({ ...deps, keyring: otherKey });
    expect(tools).toHaveLength(1);
    const executor = createToolExecutor({
      registry: createRegistry(tools),
      permissions: { modeFor: () => Promise.resolve("allow") },
      sources: { isEnabled: () => Promise.resolve(true) },
      approvals: { consume: () => Promise.resolve(true) },
      audit: () => Promise.resolve(),
      writes: memoryWriteLedger(),
    });
    const call = {
      userId: owner,
      runId: uuidv7(),
      idempotencyKey: uuidv7(),
      toolId: mcpToolId(serverId, toolName),
      rawInput: {},
      isTainted: false,
      explicitRequest: true,
    };
    const outcome = await executor.execute(call);
    expect(outcome).toEqual({ status: "failed", category: "error" });
    const [marked] = await withOwner(sql, owner, listMcpServers);
    expect(marked).toMatchObject({
      status: "needs_attention",
      lastErrorCode: "credential_unreadable",
    });
    const refreshed = await refreshMcpServer({ ...deps, keyring: otherKey }, serverId);
    expect(refreshed).toEqual({ status: "failed", code: "credential_unreadable" });
    expect(await withOwner(sql, owner, enabledMcpTools)).toEqual([]);
    const history = await withOwner(
      sql,
      owner,
      (tx) => tx<{ action: string }[]>`
        select action from audit_logs where target = ${serverId} order by id`,
    );
    expect(history.map(({ action }) => action)).toContain("mcp.discovery_failed");
  });
});
