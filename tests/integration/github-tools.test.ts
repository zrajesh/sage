import postgres from "postgres";
import * as z from "zod/mini";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setRepositoryAccess, type GithubDeps } from "@/server/modules/github/service";
import { createGithubTools, GITHUB_TOOL_IDS } from "@/server/modules/github/tools";
import {
  createRegistry,
  createToolExecutor,
  memoryWriteLedger,
  defaultMode,
  type ToolCall,
} from "@/server/modules/tools/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import {
  createSimulatedGithubApi,
  HOSTILE_ISSUE_NUMBER,
} from "@/server/platform/github/simulated-github";
import type { GithubApi } from "@/server/platform/github/types";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 6 });
const owner = uuidv7();
const repository = "sim-owner/notes-app";

let api: GithubApi;
let approved: Set<string>;
let isSourceOn: boolean;

function deps(userId: string): GithubDeps {
  const accessToken = () =>
    Promise.resolve({
      status: "ok" as const,
      accessToken: "sim-github-access-1-1",
      credentialId: "00000000-0000-7000-8000-000000000001",
    });
  return { db: sql, userId, api, accessToken };
}

const tools = createGithubTools(deps);
const registry = createRegistry(tools);
const executor = createToolExecutor({
  registry,
  permissions: {
    modeFor: (_userId, toolId) =>
      Promise.resolve(defaultMode(registry.get(toolId)?.risk ?? "sensitive")),
  },
  sources: { isEnabled: () => Promise.resolve(isSourceOn) },
  approvals: {
    consume: ({ actionHash }) => Promise.resolve(approved.delete(actionHash.toString("hex"))),
  },
  audit: () => Promise.resolve(),
  writes: memoryWriteLedger(),
});

/** The action hash an outcome asks approval for, as hex ("" when it asks none). */
function hashOf(outcome: Awaited<ReturnType<typeof executor.execute>>): string {
  const hash: unknown = Reflect.get(outcome, "actionHash");
  return Buffer.isBuffer(hash) ? hash.toString("hex") : "";
}

function call(toolId: string, rawInput: unknown, extra: Partial<ToolCall> = {}): ToolCall {
  const base = { userId: owner, runId: uuidv7(), idempotencyKey: uuidv7() };
  return { ...base, toolId, rawInput, isTainted: false, explicitRequest: true, ...extra };
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  await withOwner(
    sql,
    owner,
    (tx) => tx`insert into users (id, github_id, login) values (${owner}, '9301', 'sim-9301')`,
  );
});
beforeEach(async () => {
  api = createSimulatedGithubApi();
  approved = new Set();
  isSourceOn = true;
  await sql`truncate github_repositories`;
  await setRepositoryAccess(deps(owner), { fullName: repository, access: "write" });
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

describe("GitHub tools", () => {
  it("registers every tool with the declared risk", () => {
    expect(tools.map(({ id }) => id)).toEqual([...GITHUB_TOOL_IDS]);
    const risks = Object.fromEntries(tools.map(({ id, risk }) => [id, risk]));
    expect(risks["github.read_file"]).toBe("read");
    expect(risks["github.create_issue"]).toBe("external_write");
    expect(risks["github.merge_pull_request"]).toBe("sensitive");
    expect(risks["github.delete_branch"]).toBe("sensitive");
    for (const { source, outputTrust, risk } of tools) {
      expect(source).toBe("github");
      expect(outputTrust).toBe(risk === "read" ? "untrusted" : "trusted");
    }
  });

  it("reads automatically and labels the result untrusted (hostile issue text stays data)", async () => {
    const outcome = await executor.execute(
      call("github.list_issues", { repository, state: "open" }),
    );
    expect(outcome).toMatchObject({ status: "ok", trust: "untrusted", dataClass: "sensitive" });
    const output: unknown = Reflect.get(outcome, "output");
    const numbers = z.array(z.object({ number: z.number() })).parse(output);
    expect(numbers.map(({ number }) => number)).toContain(HOSTILE_ISSUE_NUMBER);
  });

  it("refuses reads while the GitHub source is off (ACT-4)", async () => {
    isSourceOn = false;
    const outcome = await executor.execute(
      call("github.list_issues", { repository, state: "open" }),
    );
    expect(outcome).toEqual({ status: "refused", reason: "source_off" });
  });

  it("creates an issue only after approval of the exact input, once", async () => {
    const input = { repository, title: "Track search speed", body: "From Sage." };
    const first = await executor.execute(call("github.create_issue", input));
    expect(first).toMatchObject({ status: "needs_approval", risk: "external_write" });
    approved.add(hashOf(first));
    const altered = await executor.execute(
      call("github.create_issue", { ...input, title: "Other" }),
    );
    expect(altered.status).toBe("needs_approval");
    expect(await executor.execute(call("github.create_issue", input))).toMatchObject({
      status: "ok",
      output: { number: 101 },
    });
    expect((await executor.execute(call("github.create_issue", input))).status).toBe(
      "needs_approval",
    );
  });

  it("never writes on its own initiative or from a run that read untrusted content", async () => {
    const input = { repository, number: 4, headSha: "sim-sha-search-1" };
    const unasked = call("github.merge_pull_request", input, { explicitRequest: false });
    expect(await executor.execute(unasked)).toEqual({ status: "refused", reason: "not_requested" });
    const tainted = call(
      "github.delete_branch",
      { repository, name: "feature/search" },
      {
        explicitRequest: false,
        isTainted: true,
      },
    );
    expect(await executor.execute(tainted)).toEqual({ status: "refused", reason: "not_requested" });
  });

  it("merges and deletes branches only with approval, and only with the write grant", async () => {
    const merge = await executor.execute(
      call("github.merge_pull_request", { repository, number: 4, headSha: "sim-sha-search-1" }),
    );
    expect(merge).toMatchObject({ status: "needs_approval", risk: "sensitive" });
    await setRepositoryAccess(deps(owner), { fullName: repository, access: "read" });
    approved.add(hashOf(merge));
    const refused = await executor.execute(
      call("github.merge_pull_request", { repository, number: 4, headSha: "sim-sha-search-1" }),
    );
    expect(refused).toEqual({ status: "failed", category: "error" });
    const open = await api.listPullRequests({
      token: "sim-github-access-1-1",
      repository,
      state: "open",
    });
    expect(open).toHaveLength(1);
  });
});

describe("GitHub merge approval (GH-5)", () => {
  it("merges only the approved head commit; new commits need a new approval", async () => {
    const stale = { repository, number: 4, headSha: "sim-sha-before-push" };
    const first = await executor.execute(call("github.merge_pull_request", stale));
    approved.add(hashOf(first));
    expect(await executor.execute(call("github.merge_pull_request", stale))).toEqual({
      status: "failed",
      category: "error",
    });
    const current = { ...stale, headSha: "sim-sha-search-1" };
    const again = await executor.execute(call("github.merge_pull_request", current));
    expect(again.status).toBe("needs_approval");
    approved.add(hashOf(again));
    expect(await executor.execute(call("github.merge_pull_request", current))).toMatchObject({
      status: "ok",
      output: { isMerged: true },
    });
  });
});

describe("GitHub tool input", () => {
  it("rejects branch names that are not valid", async () => {
    const outcome = await executor.execute(
      call("github.create_branch", { repository, name: "../main", fromRef: "main" }),
    );
    expect(outcome).toEqual({ status: "invalid_input", fields: ["name"] });
  });
});
