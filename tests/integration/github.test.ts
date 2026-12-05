import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  listRepositoryChoices,
  readChosen,
  setRepositoryAccess,
  writeChosen,
  type GithubDeps,
} from "@/server/modules/github/service";
import type { AccessResult } from "@/server/modules/integrations/service";
import { ownersOfRepository } from "@/server/modules/github/repository";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import { createSimulatedGithubApi } from "@/server/platform/github/simulated-github";
import type { GithubApi } from "@/server/platform/github/types";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 6 });
const owner = uuidv7();
const stranger = uuidv7();
const notes = "sim-owner/notes-app";
const website = "sim-owner/website";
const working: AccessResult = { status: "ok", accessToken: "sim-github-access-1-1" };

let api: GithubApi;

function deps(input: { userId?: string; token?: AccessResult } = {}): GithubDeps {
  const { userId = owner, token = working } = input;
  return { db: sql, userId, api, accessToken: () => Promise.resolve(token) };
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  for (const [id, githubId] of [
    [owner, "9201"],
    [stranger, "9202"],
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
  api = createSimulatedGithubApi();
  await sql`truncate github_repositories, webhook_events`;
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

describe("choosing repositories (GH-1)", () => {
  it("lists every visible repository as not chosen until the owner chooses it", async () => {
    expect(await listRepositoryChoices(deps())).toEqual([
      expect.objectContaining({ fullName: notes, access: "none" }),
      expect.objectContaining({ fullName: website, access: "none" }),
    ]);
    await setRepositoryAccess(deps(), { fullName: notes, access: "read" });
    const choices = await listRepositoryChoices(deps());
    expect(choices.map(({ access }) => access)).toEqual(["read", "none"]);
    await setRepositoryAccess(deps(), { fullName: notes, access: "none" });
    expect((await listRepositoryChoices(deps()))[0]?.access).toBe("none");
  });

  it("refuses a repository the account cannot see", async () => {
    await expect(
      setRepositoryAccess(deps(), { fullName: "someone/else", access: "read" }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("audits every change of access", async () => {
    await setRepositoryAccess(deps(), { fullName: notes, access: "write" });
    const rows = await withOwner(
      sql,
      owner,
      (tx) => tx<{ target: string; details: { access: string } }[]>`
        select target, details from audit_logs where action = 'github.repository_access'
        order by id desc limit 1`,
    );
    expect(rows).toEqual([{ target: notes, details: { access: "write" } }]);
  });
});

describe("reading and writing", () => {
  it("reads only chosen repositories; others answer not found", async () => {
    await setRepositoryAccess(deps(), { fullName: notes, access: "read" });
    const issues = await readChosen(deps(), notes, (token) =>
      api.listIssues({ token, repository: notes, state: "open" }),
    );
    expect(issues.length).toBeGreaterThan(0);
    await expect(
      readChosen(deps(), website, (token) =>
        api.listEntries({ token, repository: website, path: "" }),
      ),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("keeps one owner's choices from another owner", async () => {
    await setRepositoryAccess(deps(), { fullName: notes, access: "write" });
    await expect(
      readChosen(deps({ userId: stranger }), notes, (token) =>
        api.listIssues({ token, repository: notes, state: "open" }),
      ),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("refuses writes without the write grant (GH-4)", async () => {
    await setRepositoryAccess(deps(), { fullName: notes, access: "read" });
    const create = (token: string) =>
      api.createIssue({ token, repository: notes, title: "New", body: "" });
    await expect(writeChosen(deps(), notes, create)).rejects.toMatchObject({ status: 403 });
    await setRepositoryAccess(deps(), { fullName: notes, access: "write" });
    expect(await writeChosen(deps(), notes, create)).toEqual({ number: 101 });
  });

  it("maps provider failures to safe errors", async () => {
    await setRepositoryAccess(deps(), { fullName: notes, access: "write" });
    const remove = (token: string) => api.deleteBranch({ token, repository: notes, name: "main" });
    await expect(writeChosen(deps(), notes, remove)).rejects.toMatchObject({
      status: 409,
      code: "github_conflict",
    });
    const missing = (token: string) => api.readFile({ token, repository: notes, path: "nope" });
    await expect(readChosen(deps(), notes, missing)).rejects.toMatchObject({ status: 404 });
  });

  it("asks to reconnect when the integration has no working token", async () => {
    await setRepositoryAccess(deps(), { fullName: notes, access: "read" });
    const token: AccessResult = { status: "unavailable", reason: "needs_reconnect" };
    await expect(
      readChosen(deps({ token }), notes, (value) =>
        api.listIssues({ token: value, repository: notes, state: "open" }),
      ),
    ).rejects.toMatchObject({ code: "integration_unavailable" });
    const down: AccessResult = { status: "unavailable", reason: "provider_unavailable" };
    await expect(listRepositoryChoices(deps({ token: down }))).rejects.toMatchObject({
      status: 503,
    });
  });
});

describe("finding owners before sign-in (webhooks)", () => {
  it("finds who chose a repository and nothing else", async () => {
    await setRepositoryAccess(deps(), { fullName: notes, access: "read" });
    expect(await ownersOfRepository(sql, notes)).toEqual([owner]);
    expect(await ownersOfRepository(sql, website)).toEqual([]);
    const unscoped = await sql`select count(*)::int as count from github_repositories`;
    expect(unscoped[0]?.count).toBe(0);
  });
});
