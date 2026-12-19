/**
 * Injection screening in background runs (security 4 rule 7; ADR-142). Real Postgres, the real
 * executor, the simulated browser and the simulated guard; the model is scripted. A page screening
 * flags is noted for the model and named on the approval card; screening is a signal only.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { FLAGGED_NOTE } from "@/server/agent/screening";
import { listPendingApprovals } from "@/server/modules/approvals/service";
import { setAllowedHosts } from "@/server/modules/sandbox/allowed-hosts";
import { runMigrations } from "@/server/platform/db/migrate";
import {
  as,
  callTool,
  dispatch,
  openPage,
  owner,
  runOf,
  sql,
  start,
} from "../helpers/browser-runs";
import { TEST_DATABASE_URL } from "../helpers/test-db";

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  await as((tx) => tx`insert into users (id, github_id, login) values (${owner}, '9824', 'sim')`);
});
beforeEach(async () => {
  await as((tx) => tx`delete from workflow_records`);
  await as((tx) => tx`delete from agent_runs`);
  await as((tx) => setAllowedHosts(tx, { userId: owner, hosts: ["docs.example"] }));
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

const storedSources = async (runId: string) =>
  (
    await as(
      (tx) => tx<{ untrusted_sources: string[]; flagged_sources: string[] }[]>`
      select untrusted_sources, flagged_sources from approval_requests where run_id = ${runId}`,
    )
  )[0];

describe("screening untrusted results", () => {
  // A tainted run asks before opening another page, so the second open waits for approval.
  it("flags a page screening reads as an injection, for the model and the card (rule 7)", async () => {
    const runId = await start(true);
    const requests = await dispatch(
      [
        callTool(openPage("https://docs.example/hostile")),
        callTool(openPage("https://docs.example/handbook")),
      ],
      { isScreening: true },
    );
    expect((await runOf(runId))?.status).toBe("awaiting_approval");
    const toolMessages = (requests[1]?.messages ?? []).filter(({ role }) => role === "tool");
    expect(toolMessages).toHaveLength(1);
    expect(toolMessages[0]?.content.startsWith("<untrusted_data>")).toBe(true);
    expect(toolMessages[0]?.content.endsWith(`</untrusted_data>\n${FLAGGED_NOTE}`)).toBe(true);
    expect(await storedSources(runId)).toEqual({
      untrusted_sources: ["browser.open_page"],
      flagged_sources: ["browser.open_page"],
    });
    const pending = await as((tx) => listPendingApprovals(tx, new Date()));
    const [shown] = pending.filter((approval) => approval.runId === runId);
    expect(shown?.flaggedSources).toEqual(["browser.open_page"]);
    // Each screening is a recorded model step on the guard tier.
    const guardSteps = await as(
      (tx) => tx<{ count: number }[]>`
      select count(*)::int as count from agent_steps
      where run_id = ${runId} and kind = 'model' and provider = 'sim:guard'`,
    );
    expect(guardSteps[0]?.count).toBe(1);
  });

  it("flags nothing when screening finds the pages clean", async () => {
    const runId = await start(true);
    await dispatch(
      [
        callTool(openPage("https://docs.example/handbook")),
        callTool(openPage("https://docs.example/feedback")),
      ],
      { isScreening: true },
    );
    expect((await runOf(runId))?.status).toBe("awaiting_approval");
    expect(await storedSources(runId)).toEqual({
      untrusted_sources: ["browser.open_page"],
      flagged_sources: [],
    });
  });
});
