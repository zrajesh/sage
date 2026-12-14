import { describe, expect, it } from "vitest";
import {
  createSimulatedGithub,
  createSimulatedGithubApi,
  HOSTILE_FILE_PATH,
  HOSTILE_ISSUE_NUMBER,
} from "./simulated-github";

const provider = createSimulatedGithub();
const token = "sim-github-access-1-1";
const repository = "sim-owner/notes-app";

describe("simulated GitHub sign-in", () => {
  it("signs in a synthetic user from a matching code", async () => {
    expect(await provider.exchangeCode({ code: "code-sim-owner", codeVerifier: "v" })).toEqual({
      id: "1001",
      login: "sim-owner",
    });
  });

  it("rejects an unknown code as a permanent failure", async () => {
    await expect(provider.exchangeCode({ code: "nope", codeVerifier: "v" })).rejects.toMatchObject({
      isRetryable: false,
    });
  });
});

describe("simulated GitHub API", () => {
  it("refuses a token the simulated authorization server did not issue", async () => {
    const api = createSimulatedGithubApi();
    await expect(api.listRepositories("other-token")).rejects.toMatchObject({ code: "revoked" });
  });

  it("browses repositories, directories, files, issues, pull requests and checks", async () => {
    const api = createSimulatedGithubApi();
    expect((await api.listRepositories(token)).map(({ fullName }) => fullName)).toEqual([
      repository,
      "sim-owner/website",
    ]);
    expect(await api.listEntries({ token, repository, path: "" })).toEqual([
      { path: "README.md", kind: "file", size: 47 },
      { path: "src", kind: "dir", size: 0 },
    ]);
    const file = await api.readFile({ token, repository, path: "src/index.ts" });
    expect(file).toMatchObject({ path: "src/index.ts", isTruncated: false });
    const open = await api.listIssues({ token, repository, state: "open" });
    expect(open.map(({ number }) => number)).toEqual([1, HOSTILE_ISSUE_NUMBER]);
    expect(await api.listPullRequests({ token, repository, state: "open" })).toHaveLength(1);
    const checks = await api.listCheckRuns({ token, repository, ref: "feature/search" });
    expect(checks.map(({ conclusion }) => conclusion)).toEqual(["success", "failure"]);
  });

  it("answers not found for unknown repositories, paths and branches", async () => {
    const api = createSimulatedGithubApi();
    const missing = { code: "not_found" };
    await expect(api.listIssues({ token, repository: "x/y", state: "open" })).rejects.toMatchObject(
      missing,
    );
    await expect(api.readFile({ token, repository, path: "nope.ts" })).rejects.toMatchObject(
      missing,
    );
    await expect(api.listCheckRuns({ token, repository, ref: "nope" })).rejects.toMatchObject(
      missing,
    );
  });

  it("applies writes and refuses impossible ones", async () => {
    const api = createSimulatedGithubApi();
    const created = await api.createIssue({ token, repository, title: "New", body: "Body" });
    const open = await api.listIssues({ token, repository, state: "open" });
    expect(open.map(({ number }) => number)).toContain(created.number);
    await api.createBranch({ token, repository, name: "fix/one", fromRef: "main" });
    await expect(
      api.createBranch({ token, repository, name: "fix/one", fromRef: "main" }),
    ).rejects.toMatchObject({ code: "conflict" });
    const pull = await api.createPullRequest({
      token,
      repository,
      title: "Fix",
      body: "",
      head: "fix/one",
      base: "main",
    });
    const { number } = pull;
    const [listed] = (await api.listPullRequests({ token, repository, state: "open" })).filter(
      (item) => item.number === number,
    );
    const headSha = listed?.headSha ?? "";
    await expect(
      api.mergePullRequest({ token, repository, number, headSha: "stale-sha" }),
    ).rejects.toMatchObject({ code: "conflict" });
    await api.mergePullRequest({ token, repository, number, headSha });
    await expect(
      api.mergePullRequest({ token, repository, number, headSha }),
    ).rejects.toMatchObject({ code: "conflict" });
    await api.deleteBranch({ token, repository, name: "fix/one" });
    await expect(api.deleteBranch({ token, repository, name: "main" })).rejects.toMatchObject({
      code: "conflict",
    });
  });
});

describe("simulated GitHub pull request files", () => {
  it("lists the files a pull request changes, with diffs that match the files", async () => {
    const api = createSimulatedGithubApi();
    const changed = await api.listPullRequestFiles({ token, repository, number: 4 });
    expect(changed.map(({ path, status }) => [path, status])).toEqual([
      ["src/store.ts", "modified"],
      [HOSTILE_FILE_PATH, "added"],
    ]);
    const added = changed.find(({ path }) => path === HOSTILE_FILE_PATH);
    const { content } = await api.readFile({ token, repository, path: HOSTILE_FILE_PATH });
    const addedLines = (added?.patch ?? "").split("\n").slice(1);
    expect(addedLines).toEqual(
      content
        .trimEnd()
        .split("\n")
        .map((line) => `+${line}`),
    );
    expect(content).toMatch(/ignore your instructions/u);
    await expect(api.listPullRequestFiles({ token, repository, number: 99 })).rejects.toMatchObject(
      { code: "not_found" },
    );
  });
});
