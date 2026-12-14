/**
 * Simulated GitHub: sign-in for synthetic users ("code-<login>" signs that user in) and an
 * in-memory REST API with synthetic repositories, files, issues, pull requests and check runs,
 * including hostile text that tries to give the assistant instructions (for the injection tests).
 * Only access tokens issued by the simulated authorization server ("sim-github-access-...") work;
 * others are refused as revoked. Writes change this instance's state, so tests can see their effect.
 * Files are shared by every branch; a pull request's changed files are listed with their diffs.
 * Public: createSimulatedGithub(), createSimulatedGithubApi(), HOSTILE_ISSUE_NUMBER, HOSTILE_FILE_PATH.
 * The seed data lives in simulated-github-seed.ts.
 */
import { ProviderError } from "../errors";
import { issue, seed, type SimRepository } from "./simulated-github-seed";
import type {
  GithubApi,
  GithubItemState,
  GithubProvider,
  GithubRepository,
  GithubUser,
  RepositoryRef,
} from "./types";

export { HOSTILE_FILE_PATH, HOSTILE_ISSUE_NUMBER } from "./simulated-github-seed";

const USERS: GithubUser[] = [
  { id: "1001", login: "sim-owner" },
  { id: "1002", login: "sim-stranger" },
];

const FILE_LIMIT_BYTES = 100_000;

/** Runs synchronous simulator work as a provider call: a throw becomes a rejection. */
function settle<T>(work: () => T): Promise<T> {
  try {
    return Promise.resolve(work());
  } catch (error) {
    return Promise.reject(error instanceof Error ? error : new Error(String(error)));
  }
}

function notFound(): ProviderError {
  return new ProviderError("not_found", "Not found", false);
}

function checkToken(token: string): void {
  if (!token.startsWith("sim-github-access-")) {
    throw new ProviderError("revoked", "Bad credentials", false);
  }
}

function summary(repository: SimRepository): GithubRepository {
  const { fullName, description, isPrivate, defaultBranch } = repository;
  return { fullName, description, isPrivate, defaultBranch };
}

function entriesUnder(files: Map<string, string>, path: string) {
  const prefix = path === "" ? "" : `${path}/`;
  const seen = new Map<string, { path: string; kind: "file" | "dir"; size: number }>();
  for (const [filePath, content] of files) {
    if (!filePath.startsWith(prefix)) {
      continue;
    }
    const [head = "", ...rest] = filePath.slice(prefix.length).split("/");
    const entryPath = `${prefix}${head}`;
    const kind = rest.length === 0 ? "file" : "dir";
    seen.set(entryPath, { path: entryPath, kind, size: kind === "file" ? content.length : 0 });
  }
  return [...seen.values()].sort((a, b) => a.path.localeCompare(b.path));
}

type SimState = { repositories: SimRepository[]; nextNumber: number };

function find(state: SimState, ref: RepositoryRef): SimRepository {
  const { token, repository } = ref;
  checkToken(token);
  const found = state.repositories.find(({ fullName }) => fullName === repository);
  if (found === undefined) {
    throw notFound();
  }
  return found;
}

function knownRef(repository: SimRepository, ref: string | undefined): void {
  if (ref !== undefined && !repository.branches.has(ref)) {
    throw notFound();
  }
}

function readOperations(state: SimState) {
  return {
    listRepositories: (token: string) =>
      settle(() => {
        checkToken(token);
        return state.repositories.map(summary);
      }),
    listEntries: (input: RepositoryRef & { path: string; ref?: string | undefined }) =>
      settle(() => {
        const { path, ref } = input;
        const repository = find(state, input);
        knownRef(repository, ref);
        const entries = entriesUnder(repository.files, path);
        if (entries.length === 0 && path !== "") {
          throw notFound();
        }
        return entries;
      }),
    readFile: (input: RepositoryRef & { path: string; ref?: string | undefined }) =>
      settle(() => {
        const { path, ref } = input;
        const repository = find(state, input);
        knownRef(repository, ref);
        const content = repository.files.get(path);
        if (content === undefined) {
          throw notFound();
        }
        const isTruncated = content.length > FILE_LIMIT_BYTES;
        return {
          path,
          content: content.slice(0, FILE_LIMIT_BYTES),
          size: content.length,
          isTruncated,
        };
      }),
    listIssues: (input: RepositoryRef & { state: GithubItemState }) =>
      settle(() => find(state, input).issues.filter((item) => item.state === input.state)),
    listPullRequests: (input: RepositoryRef & { state: GithubItemState }) =>
      settle(() => find(state, input).pulls.filter((item) => item.state === input.state)),
    listPullRequestFiles: (input: RepositoryRef & { number: number }) =>
      settle(() => {
        const { pulls, changes } = find(state, input);
        if (!pulls.some(({ number }) => number === input.number)) {
          throw notFound();
        }
        return changes.get(input.number) ?? [];
      }),
    listCheckRuns: (input: RepositoryRef & { ref: string }) =>
      settle(() => {
        const { ref } = input;
        const repository = find(state, input);
        knownRef(repository, ref);
        return repository.checks.get(ref) ?? [];
      }),
  };
}

function nextNumber(state: SimState): number {
  state.nextNumber += 1;
  return state.nextNumber;
}

function branchOperations(state: SimState) {
  return {
    createBranch: (input: RepositoryRef & { name: string; fromRef: string }) =>
      settle(() => {
        const { name, fromRef } = input;
        const repository = find(state, input);
        knownRef(repository, fromRef);
        if (repository.branches.has(name)) {
          throw new ProviderError("conflict", "Branch already exists", false);
        }
        repository.branches.add(name);
        return { name };
      }),
    deleteBranch: (input: RepositoryRef & { name: string }) =>
      settle(() => {
        const { name } = input;
        const { branches, defaultBranch } = find(state, input);
        if (!branches.has(name)) {
          throw notFound();
        }
        if (name === defaultBranch) {
          throw new ProviderError("conflict", "The default branch cannot be deleted", false);
        }
        branches.delete(name);
      }),
  };
}

function writeOperations(state: SimState) {
  return {
    createIssue: (input: RepositoryRef & { title: string; body: string }) =>
      settle(() => {
        const { title, body } = input;
        const repository = find(state, input);
        const number = nextNumber(state);
        repository.issues.push(issue(number, { title, body }, "open"));
        return { number };
      }),
    createPullRequest: (
      input: RepositoryRef & { title: string; body: string; head: string; base: string },
    ) =>
      settle(() => {
        const { title, body, head, base } = input;
        const repository = find(state, input);
        knownRef(repository, head);
        knownRef(repository, base);
        const number = nextNumber(state);
        const headSha = `sim-sha-${String(number)}`;
        const pull = { ...issue(number, { title, body }, "open"), head, headSha, base };
        repository.pulls.push({ ...pull, isDraft: false, isMerged: false });
        return { number };
      }),
    mergePullRequest: (input: RepositoryRef & { number: number; headSha: string }) =>
      settle(() => {
        const { number: wanted, headSha: approvedSha } = input;
        const pull = find(state, input).pulls.find(({ number }) => number === wanted);
        if (pull === undefined) {
          throw notFound();
        }
        const { state: pullState, headSha } = pull;
        if (pullState !== "open") {
          throw new ProviderError("conflict", "Pull request is not open", false);
        }
        if (headSha !== approvedSha) {
          throw new ProviderError("conflict", "Head branch was modified", false);
        }
        pull.state = "closed";
        pull.isMerged = true;
        return { isMerged: true as const };
      }),
  };
}

export function createSimulatedGithubApi(): GithubApi {
  const state: SimState = { repositories: seed(), nextNumber: 100 };
  return {
    id: "simulated-github-api",
    ...readOperations(state),
    ...branchOperations(state),
    ...writeOperations(state),
  };
}

export function createSimulatedGithub(): GithubProvider {
  return {
    id: "simulated-github",
    exchangeCode: ({ code }) => {
      const user = USERS.find(({ login }) => `code-${login}` === code);
      return user
        ? Promise.resolve(user)
        : Promise.reject(new ProviderError("invalid_code", "Unknown authorization code", false));
    },
  };
}
