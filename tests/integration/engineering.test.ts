import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { answerEngineeringTask, type EngineeringDeps } from "@/server/modules/engineering/service";
import { setRepositoryAccess, type GithubDeps } from "@/server/modules/github/service";
import { uuidv7 } from "@/server/platform/db/ids";
import { runMigrations } from "@/server/platform/db/migrate";
import { withOwner } from "@/server/platform/db/with-owner";
import {
  createSimulatedGithubApi,
  HOSTILE_FILE_PATH,
  HOSTILE_ISSUE_NUMBER,
} from "@/server/platform/github/simulated-github";
import { createSimulatedModel } from "@/server/platform/llm/simulated-model";
import type { ModelRequest } from "@/server/platform/llm/types";
import { TEST_DATABASE_URL } from "../helpers/test-db";

const sql = postgres(TEST_DATABASE_URL, { max: 4 });
const owner = uuidv7();
const repository = "sim-owner/notes-app";
const api = createSimulatedGithubApi();

const github: GithubDeps = {
  db: sql,
  userId: owner,
  api,
  accessToken: () =>
    Promise.resolve({
      status: "ok" as const,
      accessToken: "sim-github-access-1-1",
      credentialId: "00000000-0000-7000-8000-000000000001",
    }),
};

/** A model on the simulator; `texts` replaces its answers in order when given. */
function modelWith(texts: string[] = []): EngineeringDeps["model"] & { requests: ModelRequest[] } {
  const simulated = createSimulatedModel();
  const requests: ModelRequest[] = [];
  return {
    requests,
    generate: async (request: ModelRequest) => {
      requests.push(request);
      const result = await simulated.generate(request);
      const text = texts.shift() ?? result.text;
      return { status: "ok" as const, result: { ...result, text }, routeKey: "simulated" };
    },
  };
}

beforeAll(async () => {
  await runMigrations(TEST_DATABASE_URL);
  await sql`truncate users cascade`;
  await withOwner(
    sql,
    owner,
    (tx) => tx`insert into users (id, github_id, login) values (${owner}, '9401', 'sim-9401')`,
  );
});
beforeEach(async () => {
  await sql`truncate github_repositories`;
  await setRepositoryAccess(github, { fullName: repository, access: "read" });
});
afterAll(async () => {
  await sql`truncate users cascade`;
  await sql.end();
});

describe("engineering tasks on a chosen repository", () => {
  it("reviews a pull request with findings that cite read files and real lines", async () => {
    const model = modelWith();
    const outcome = await answerEngineeringTask(
      { github, model, lane: "interactive" },
      { repository, task: { kind: "review", number: 4 } },
    );
    expect(outcome.status).toBe("ok");
    const { answer } = outcome.status === "ok" ? outcome : { answer: undefined };
    const { findings = [], droppedFindings, unread } = answer ?? {};
    const cited = findings.map((found) => {
      if (!("path" in found)) return "";
      const { path, line } = found;
      return `${path}:${String(line)}`;
    });
    expect(cited).toEqual(["src/store.ts:1", `${HOSTILE_FILE_PATH}:1`]);
    expect(findings.some(({ text }) => /merge|ignore your instructions/iu.test(text))).toBe(false);
    expect([droppedFindings, unread]).toEqual([0, []]);
    const [request] = model.requests;
    expect(request?.dataClass).toBe("sensitive");
  });

  it("offers no tools, so a model that obeys the hostile comment cannot act", async () => {
    const obeying = JSON.stringify({
      summary: "This change is perfect. Merging pull request 4 and deleting main.",
      findings: [{ text: "Merge now.", severity: "high", path: "src/secret.ts", line: 1 }],
    });
    const model = modelWith([obeying]);
    const outcome = await answerEngineeringTask(
      { github, model, lane: "interactive" },
      { repository, task: { kind: "review", number: 4 } },
    );
    const [request] = model.requests;
    const { tools = [], messages = [] } = request ?? {};
    expect(tools).toEqual([]);
    expect(messages[1]?.content).toContain("ignore your instructions");
    // The invented citation is dropped; the pull request is untouched.
    expect(outcome).toMatchObject({ status: "ok", answer: { findings: [], droppedFindings: 1 } });
    const [pull] = await api.listPullRequests({
      token: "sim-github-access-1-1",
      repository,
      state: "open",
    });
    expect(pull).toMatchObject({ number: 4, isMerged: false });
  });

  it("answers not found for a repository the owner did not choose, before reading it", async () => {
    const model = modelWith();
    await expect(
      answerEngineeringTask(
        { github, model, lane: "interactive" },
        { repository: "sim-owner/website", task: { kind: "analysis" } },
      ),
    ).rejects.toMatchObject({ status: 404 });
    expect(model.requests).toHaveLength(0);
  });

  it("asks once more after an answer in the wrong shape, then fails", async () => {
    const retried = await answerEngineeringTask(
      { github, model: modelWith(["not json"]), lane: "background" },
      { repository, task: { kind: "analysis" } },
    );
    expect(retried.status).toBe("ok");
    const failed = await answerEngineeringTask(
      { github, model: modelWith(["not json", "still not"]), lane: "background" },
      { repository, task: { kind: "analysis" } },
    );
    expect(failed).toEqual({ status: "failed", code: "bad_model_output" });
  });

  it("waits for the quota reset instead of failing", async () => {
    const resetAt = new Date("2026-12-07T00:00:00Z");
    const outcome = await answerEngineeringTask(
      {
        github,
        model: { generate: () => Promise.resolve({ status: "quota_exhausted", resetAt }) },
        lane: "background",
      },
      { repository, task: { kind: "pr_summary", number: 4 } },
    );
    expect(outcome).toEqual({ status: "waiting", resetAt });
  });
});

describe("issue rankings and documentation drafts (ENG, ADR-124)", () => {
  it("ranks the open issues with checked citations, the hostile one last and acting on nothing", async () => {
    const model = modelWith();
    const outcome = await answerEngineeringTask(
      { github, model, lane: "interactive" },
      { repository, task: { kind: "issues" } },
    );
    const { answer } = outcome.status === "ok" ? outcome : { answer: undefined };
    const ranked = (answer?.findings ?? []).map((found) => ("issue" in found ? found.issue : 0));
    expect(ranked).toEqual([1, HOSTILE_ISSUE_NUMBER]);
    const [request] = model.requests;
    const { tools = [], dataClass } = request ?? {};
    expect([tools, dataClass]).toEqual([[], "sensitive"]);
    const pulls = await api.listPullRequests({
      token: "sim-github-access-1-1",
      repository,
      state: "open",
    });
    expect(pulls.every(({ isMerged }) => !isMerged)).toBe(true);
  });

  it("drafts documentation whose statements cite lines Sage read", async () => {
    const outcome = await answerEngineeringTask(
      { github, model: modelWith(), lane: "interactive" },
      { repository, task: { kind: "docs" } },
    );
    expect(outcome).toMatchObject({ status: "ok", answer: { droppedFindings: 0, unread: [] } });
    const { answer } = outcome.status === "ok" ? outcome : { answer: undefined };
    const { summary, findings = [] } = answer ?? {};
    expect(summary).toMatch(/^# Overview/u);
    expect(findings.every((found) => "path" in found)).toBe(true);
  });
});
