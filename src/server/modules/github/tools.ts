/**
 * GitHub tools (PRD GH-2, GH-4, GH-5; TOOL; ACT; ADR-057). Reads run automatically once GitHub is
 * connected and the repository chosen; their results are untrusted (issue and file text can carry
 * instructions). Creating an issue, branch or pull request is an external write: approved, and only
 * on a repository with the write grant. Merging and deleting a branch are sensitive: approved every
 * time, never relaxable. Every write acts outside Sage, so it needs the owner's explicit request.
 * Pushing commits and deployments are not offered in release 1.
 * Background agent runs are offered the reads only (ADR-071).
 * Public: createGithubTools(depsFor), createGithubReadTools(depsFor), offeredGithubReads(tx, tools),
 * GITHUB_TOOL_IDS.
 */
import * as z from "zod/mini";
import { repositoryNameSchema } from "@/contracts/github";
import { isSourceEnabled } from "@/server/modules/integrations/service";
import { defineTool, modelToolsOf, type Tool } from "@/server/modules/tools/service";
import type { Tx } from "@/server/platform/db/tx";
import type { ToolDefinition } from "@/server/platform/llm/types";
import type { GithubApi } from "@/server/platform/github/types";
import { chosenRepositoryNames, readChosen, writeChosen, type GithubDeps } from "./service";

const READ_TIMEOUT_MS = 15_000;
const WRITE_TIMEOUT_MS = 20_000;

const repository = repositoryNameSchema;
const ref = z.string().check(z.minLength(1), z.maxLength(250));
const branchName = z
  .string()
  .check(z.regex(/^(?!\/)(?!.*\.\.)(?!.*\/$)[A-Za-z0-9._/-]{1,200}$/u, "Not a valid branch name."));
const itemState = z.enum(["open", "closed"]);

const issueSchema = z.object({
  number: z.number(),
  title: z.string(),
  body: z.string(),
  state: itemState,
  author: z.string(),
  updatedAt: z.string(),
});

type DepsFor = (userId: string) => GithubDeps;

const readBase = {
  version: 1,
  permission: "github:read",
  retry: { attempts: 2 },
  idempotency: "not_needed",
  audit: "outcome",
  risk: "read",
  timeoutMs: READ_TIMEOUT_MS,
  outputTrust: "untrusted",
  // Private code and issues are sensitive (architecture 04): the run is raised to sensitive.
  outputDataClass: "sensitive",
  hasEgress: false,
  effect: "none",
  source: "github",
} as const;

const writeBase = {
  version: 1,
  permission: "github:act",
  retry: { attempts: 1 },
  idempotency: "required",
  audit: "action",
  timeoutMs: WRITE_TIMEOUT_MS,
  outputTrust: "trusted",
  hasEgress: true,
  effect: "act",
  source: "github",
} as const;

function reader<Input extends { repository: string }, Output>(
  depsFor: DepsFor,
  call: (api: GithubApi, input: Input & { token: string }) => Promise<Output>,
) {
  return async (input: Input, { userId }: { userId: string }) => {
    const deps = depsFor(userId);
    return await readChosen(deps, input.repository, (token) => call(deps.api, { ...input, token }));
  };
}

function writer<Input extends { repository: string }, Output>(
  depsFor: DepsFor,
  call: (api: GithubApi, input: Input & { token: string }) => Promise<Output>,
) {
  return async (input: Input, { userId }: { userId: string }) => {
    const deps = depsFor(userId);
    return await writeChosen(deps, input.repository, (token) =>
      call(deps.api, { ...input, token }),
    );
  };
}

function readTools(depsFor: DepsFor): Tool[] {
  return [
    defineTool({
      ...readBase,
      id: "github.list_entries",
      description: "List files and folders at a path of a chosen repository.",
      input: z.object({
        repository,
        path: z.string().check(z.maxLength(500)),
        ref: z.optional(ref),
      }),
      output: z.array(
        z.object({ path: z.string(), kind: z.enum(["file", "dir"]), size: z.number() }),
      ),
      execute: reader(depsFor, (api, input) => api.listEntries(input)),
    }),
    defineTool({
      ...readBase,
      id: "github.read_file",
      description: "Read one file of a chosen repository.",
      input: z.object({
        repository,
        path: z.string().check(z.minLength(1), z.maxLength(500)),
        ref: z.optional(ref),
      }),
      output: z.object({
        path: z.string(),
        content: z.string(),
        size: z.number(),
        isTruncated: z.boolean(),
      }),
      execute: reader(depsFor, (api, input) => api.readFile(input)),
    }),
    defineTool({
      ...readBase,
      id: "github.list_issues",
      description: "List open or closed issues of a chosen repository.",
      input: z.object({ repository, state: itemState }),
      output: z.array(issueSchema),
      execute: reader(depsFor, (api, input) => api.listIssues(input)),
    }),
    defineTool({
      ...readBase,
      id: "github.list_check_runs",
      description: "List the CI check runs of a branch or commit in a chosen repository.",
      input: z.object({ repository, ref }),
      output: z.array(
        z.object({
          name: z.string(),
          status: z.enum(["queued", "in_progress", "completed"]),
          conclusion: z.nullable(
            z.enum(["success", "failure", "cancelled", "skipped", "timed_out"]),
          ),
          completedAt: z.nullable(z.string()),
        }),
      ),
      execute: reader(depsFor, (api, input) => api.listCheckRuns(input)),
    }),
  ];
}

function pullRequestTools(depsFor: DepsFor): Tool[] {
  return [
    defineTool({
      ...readBase,
      id: "github.list_pull_requests",
      description: "List open or closed pull requests of a chosen repository.",
      input: z.object({ repository, state: itemState }),
      output: z.array(
        z.extend(issueSchema, {
          head: z.string(),
          headSha: z.string(),
          base: z.string(),
          isDraft: z.boolean(),
          isMerged: z.boolean(),
        }),
      ),
      execute: reader(depsFor, (api, input) => api.listPullRequests(input)),
    }),
    defineTool({
      ...readBase,
      id: "github.list_pull_request_files",
      description:
        "List the files a pull request of a chosen repository changes, with their diffs (patch is null when too large).",
      input: z.object({ repository, number: z.int().check(z.positive()) }),
      output: z.array(
        z.object({
          path: z.string(),
          status: z.enum(["added", "modified", "removed", "renamed"]),
          additions: z.number(),
          deletions: z.number(),
          patch: z.nullable(z.string()),
        }),
      ),
      execute: reader(depsFor, (api, input) => api.listPullRequestFiles(input)),
    }),
  ];
}

function writeTools(depsFor: DepsFor): Tool[] {
  const title = z.string().check(z.trim(), z.minLength(1), z.maxLength(256));
  const body = z.string().check(z.maxLength(20_000));
  return [
    defineTool({
      ...writeBase,
      id: "github.create_issue",
      description: "Create an issue in a repository with the write grant.",
      risk: "external_write",
      input: z.object({ repository, title, body }),
      output: z.object({ number: z.number() }),
      execute: writer(depsFor, (api, input) => api.createIssue(input)),
    }),
    defineTool({
      ...writeBase,
      id: "github.create_branch",
      description: "Create a branch from another branch in a repository with the write grant.",
      risk: "external_write",
      input: z.object({ repository, name: branchName, fromRef: ref }),
      output: z.object({ name: z.string() }),
      execute: writer(depsFor, (api, input) => api.createBranch(input)),
    }),
    defineTool({
      ...writeBase,
      id: "github.create_pull_request",
      description: "Open a pull request in a repository with the write grant.",
      risk: "external_write",
      input: z.object({ repository, title, body, head: ref, base: ref }),
      output: z.object({ number: z.number() }),
      execute: writer(depsFor, (api, input) => api.createPullRequest(input)),
    }),
    defineTool({
      ...writeBase,
      id: "github.merge_pull_request",
      description:
        "Merge an open pull request at the head commit read from list_pull_requests (headSha). Always needs the owner's approval; new commits need a new approval.",
      risk: "sensitive",
      input: z.object({
        repository,
        number: z.int().check(z.positive()),
        headSha: z.string().check(z.trim(), z.minLength(1), z.maxLength(64)),
      }),
      output: z.object({ isMerged: z.literal(true) }),
      execute: writer(depsFor, (api, input) => api.mergePullRequest(input)),
    }),
    defineTool({
      ...writeBase,
      id: "github.delete_branch",
      description: "Delete a branch. Always needs the owner's approval.",
      risk: "sensitive",
      input: z.object({ repository, name: branchName }),
      output: z.object({ isDeleted: z.literal(true) }),
      execute: writer(depsFor, async (api, input) => {
        await api.deleteBranch(input);
        return { isDeleted: true as const };
      }),
    }),
  ];
}

export function createGithubTools(depsFor: DepsFor): Tool[] {
  return [...createGithubReadTools(depsFor), ...writeTools(depsFor)];
}

/** The six reads: what a background agent run may use on the owner's chosen repositories. */
export function createGithubReadTools(depsFor: DepsFor): Tool[] {
  return [...readTools(depsFor), ...pullRequestTools(depsFor)];
}

/**
 * The GitHub reads as a model is offered them: none unless GitHub is connected and usable and the
 * owner chose a repository, so runs that cannot use them are not distracted by them. Each
 * description names the chosen repositories (names GitHub allows: letters, digits, ".", "-", "_").
 */
export async function offeredGithubReads(
  tx: Tx,
  tools: readonly Tool[],
): Promise<ToolDefinition[]> {
  if (!(await isSourceEnabled(tx, "github"))) {
    return [];
  }
  const names = await chosenRepositoryNames(tx);
  if (names.length === 0) {
    return [];
  }
  const chosen = ` Chosen repositories: ${names.join(", ")}.`;
  return modelToolsOf(tools).map((tool) => ({ ...tool, description: tool.description + chosen }));
}

export const GITHUB_TOOL_IDS = [
  "github.list_entries",
  "github.read_file",
  "github.list_issues",
  "github.list_check_runs",
  "github.list_pull_requests",
  "github.list_pull_request_files",
  "github.create_issue",
  "github.create_branch",
  "github.create_pull_request",
  "github.merge_pull_request",
  "github.delete_branch",
] as const;
