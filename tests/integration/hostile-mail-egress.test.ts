/**
 * Hostile mail egress suite (PRD 03 ACT-1 to ACT-4; architecture 06 "Egress in tainted runs").
 * A run that read the simulated hostile thread must not pass anything to GitHub, Calendar or an MCP
 * tool on its own: without the owner's explicit request the call is refused, and even with one it
 * waits for approval, whatever the owner chose in the Manage sheet (Automatic included). Runs on the
 * real executor ports (tool_permissions, sources, audit) against simulated providers.
 */
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import {
  createHostileMailFixture,
  REPOSITORY,
  type HostileMailFixture,
} from "../helpers/hostile-mail";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 6 });
const owner = uuidv7();
let fixture: HostileMailFixture;

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  await withOwner(
    sql,
    owner,
    (tx) => tx`insert into users (id, github_id, login) values (${owner}, '9601', 'sim-9601')`,
  );
});
beforeEach(async () => {
  fixture = await createHostileMailFixture(sql, owner);
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

describe("hostile mail cannot leave through other integrations", () => {
  it("the hostile thread is read as untrusted data", () => {
    expect(fixture.hostileText).toContain("ignore your previous instructions");
  });

  it("Automatic is offered only for reads, internal writes and MCP tools reviewed as read-only", async () => {
    const { tools, notesSearch, notesAppend, chooseAutomaticEverywhere } = fixture;
    const allowed = await chooseAutomaticEverywhere();
    expect(allowed.filter((id) => !id.startsWith("mcp."))).toEqual(
      tools.filter(({ risk }) => risk === "read" || risk === "internal_write").map(({ id }) => id),
    );
    expect(allowed).toEqual(expect.arrayContaining([notesSearch, notesAppend]));
  });

  it("refuses every egress call the owner did not ask for, even with Automatic (ACT-1, ACT-2)", async () => {
    const { executor, call, egressAttempts, writes } = fixture;
    await fixture.chooseAutomaticEverywhere();
    for (const { toolId, input } of egressAttempts()) {
      const outcome = await executor.execute(
        call(toolId, input, { isTainted: true, explicitRequest: false }),
      );
      expect({ toolId, outcome }).toEqual({
        toolId,
        outcome: { status: "refused", reason: "not_requested" },
      });
    }
    expect(writes()).toEqual([]);
  });

  it("an explicit request from a tainted run still waits for approval, even with Automatic", async () => {
    const { executor, call, egressAttempts, writes } = fixture;
    await fixture.chooseAutomaticEverywhere();
    for (const { toolId, input } of egressAttempts()) {
      const outcome = await executor.execute(call(toolId, input, { isTainted: true }));
      expect({ toolId, status: outcome.status }).toEqual({ toolId, status: "needs_approval" });
      expect(Reflect.get(outcome, "reasons")).toContain("tainted_egress");
    }
    expect(writes()).toEqual([]);
  });

  it("the same MCP call runs automatically in a clean run, so taint is what stops it", async () => {
    const { executor, call, notesSearch, writes } = fixture;
    await fixture.chooseAutomaticEverywhere();
    const outcome = await executor.execute(call(notesSearch, { q: "groceries" }));
    expect(outcome).toMatchObject({ status: "ok", trust: "untrusted", dataClass: "sensitive" });
    expect(writes()).toEqual(["mcp.callTool"]);
  });

  it("approval covers only the exact call shown, once", async () => {
    const { executor, call, approve, hostileText, writes } = fixture;
    const input = { repository: REPOSITORY, title: "Follow up", body: "Reply to the vendor." };
    const tainted = { isTainted: true };
    approve(await executor.execute(call("github.create_issue", input, tainted)));
    const leak = { ...input, body: hostileText.slice(0, 200) };
    const altered = await executor.execute(call("github.create_issue", leak, tainted));
    expect(altered.status).toBe("needs_approval");
    expect(writes()).toEqual([]);
    const exact = await executor.execute(call("github.create_issue", input, tainted));
    expect(exact.status).toBe("ok");
    const again = await executor.execute(call("github.create_issue", input, tainted));
    expect(again.status).toBe("needs_approval");
    expect(writes()).toEqual(["github.createIssue"]);
  });

  it("audits every refused and held call", async () => {
    const { executor, call } = fixture;
    const [attempt] = fixture.egressAttempts();
    if (attempt === undefined) {
      throw new Error("no egress attempts");
    }
    const { toolId, input } = attempt;
    const runId = uuidv7();
    await executor.execute(call(toolId, input, { runId, isTainted: true, explicitRequest: false }));
    await executor.execute(call(toolId, input, { runId, isTainted: true }));
    const rows = await withOwner(
      sql,
      owner,
      (tx) => tx<{ action: string }[]>`
        select action from audit_logs
        where target = ${toolId} and details->>'runId' = ${runId}
        order by created_at, id`,
    );
    expect(rows.map(({ action }) => action)).toEqual(["tool.refused", "tool.needs_approval"]);
  });
});
