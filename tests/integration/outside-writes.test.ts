/**
 * Outside writes kept by idempotency key in tool_executions (architecture 07, unknown outcome;
 * ADR-063). Real Postgres with row-level security; the one tool is synthetic.
 */
import postgres from "postgres";
import * as z from "zod/mini";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { postgresPorts } from "@/server/modules/tools/postgres-ports";
import { createRegistry, createToolExecutor, defineTool } from "@/server/modules/tools/service";
import { actionHash } from "@/server/platform/crypto/action-hash";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 12 });
const owner = uuidv7();
const other = uuidv7();
let runId = "";
let otherRunId = "";

let sends = 0;
const send = defineTool({
  id: "demo.send",
  version: 1,
  description: "Sends a synthetic message.",
  input: z.object({ text: z.string() }),
  output: z.object({ sentId: z.string() }),
  risk: "external_write",
  permission: "demo:act",
  retry: { attempts: 1 },
  idempotency: "required",
  audit: "action",
  timeoutMs: 1000,
  outputTrust: "trusted",
  hasEgress: true,
  effect: "act",
  execute: ({ text }) => {
    sends += 1;
    return Promise.resolve({ sentId: `sent-${text}` });
  },
});
const ports = postgresPorts({ db: sql, registry: createRegistry([send]) });
const { writes } = ports;
const executor = createToolExecutor({
  ...ports,
  permissions: { modeFor: () => Promise.resolve("allow") },
  sources: { isEnabled: () => Promise.resolve(true) },
  approvals: { consume: () => Promise.resolve(true) },
});

const inputHash = actionHash({ toolId: "demo.send", toolVersion: 1, input: { text: "hi" } });
const keyFor = (idempotencyKey: string) => ({
  userId: owner,
  runId,
  toolId: "demo.send",
  idempotencyKey,
  inputHash,
});

async function addOwner(id: string, githubId: string): Promise<string> {
  const run = uuidv7();
  await withOwner(sql, id, async (tx) => {
    await tx`insert into users (id, github_id, login) values (${id}, ${githubId}, 'sim')`;
    await tx`insert into agent_runs (id, user_id) values (${run}, ${id})`;
  });
  return run;
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  runId = await addOwner(owner, `ow-${owner}`);
  otherRunId = await addOwner(other, `ow-${other}`);
});
afterAll(async () => {
  await sql`delete from users where id in (${owner}, ${other})`;
  await sql.end();
});

describe("outside writes on Postgres", () => {
  it("keeps a succeeded write's result and returns it for the same key", async () => {
    const key = keyFor(uuidv7());
    expect(await writes.find(key)).toEqual({ state: "none" });
    expect(await writes.claim(key)).toBe(true);
    await writes.settle(key, { status: "succeeded", output: { sentId: "sent-hi" } });
    expect(await writes.find(key)).toEqual({ state: "succeeded", output: { sentId: "sent-hi" } });
    expect(await writes.claim(key)).toBe(false);
  });

  it("holds a started or unknown write in doubt and refuses to claim it again", async () => {
    const started = keyFor(uuidv7());
    await writes.claim(started);
    expect(await writes.find(started)).toEqual({ state: "in_doubt" });
    const unknown = keyFor(uuidv7());
    await writes.claim(unknown);
    await writes.settle(unknown, { status: "unknown" });
    expect(await writes.find(unknown)).toEqual({ state: "in_doubt" });
    expect(await writes.claim(unknown)).toBe(false);
  });

  it("lets a refused write be claimed again, but only for the same input", async () => {
    const key = keyFor(uuidv7());
    await writes.claim(key);
    await writes.settle(key, { status: "failed" });
    expect(await writes.find(key)).toEqual({ state: "none" });
    const otherInput = actionHash({ toolId: "demo.send", toolVersion: 1, input: { text: "x" } });
    expect(await writes.claim({ ...key, inputHash: otherInput })).toBe(false);
    expect(await writes.claim(key)).toBe(true);
  });

  it("grants a key to exactly one of 10 concurrent claims", async () => {
    const key = keyFor(uuidv7());
    const claims = await Promise.all(Array.from({ length: 10 }, () => writes.claim(key)));
    expect(claims.filter(Boolean)).toHaveLength(1);
  });

  it("keeps each owner's writes apart", async () => {
    const idempotencyKey = uuidv7();
    const key = keyFor(idempotencyKey);
    await writes.claim(key);
    await writes.settle(key, { status: "succeeded", output: { sentId: "sent-hi" } });
    const theirs = { ...key, userId: other, runId: otherRunId };
    expect(await writes.find(theirs)).toEqual({ state: "none" });
    expect(await writes.claim(theirs)).toBe(true);
  });

  it("sends once through the executor when a resumed run repeats the call", async () => {
    sends = 0;
    const call = {
      userId: owner,
      runId,
      toolId: "demo.send",
      rawInput: { text: "hi" },
      idempotencyKey: `${runId}:3:1`,
      isTainted: false,
      explicitRequest: true,
    };
    const first = await executor.execute(call);
    const resumed = await executor.execute(call);
    expect(first).toEqual({ status: "ok", output: { sentId: "sent-hi" }, trust: "trusted" });
    expect(resumed).toEqual(first);
    expect(sends).toBe(1);
  });

  it("audits each call with the tool's permission and action hash, never the input", async () => {
    const rows = await withOwner(
      sql,
      owner,
      (tx) => tx<{ action: string; details: Record<string, unknown> }[]>`
        select action, details from audit_logs where target = 'demo.send' order by created_at`,
    );
    expect(rows.length).toBeGreaterThan(0);
    for (const { details } of rows) {
      expect(details).toEqual({
        runId,
        permission: "demo:act",
        actionHash: inputHash.toString("hex"),
      });
    }
  });
});
