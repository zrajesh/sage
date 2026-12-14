/**
 * GitHub contracts. GithubProvider is what sign-in needs; GithubApi is what the GitHub integration
 * (PRD GH-1 to GH-5) needs from the REST API, called with the integration's access token. Failures
 * are ProviderError: "revoked" (the token no longer works), "not_found" (no such repository, path,
 * branch or number, or one the token cannot see), "conflict" (the branch already exists, the pull
 * request cannot be merged), "rate_limited" (a RateLimitError with the seconds until the limit
 * resets: a 429, or a 403 with Retry-After or an exhausted quota, see provider-rate-limit.ts) or a
 * retryable code. Every call has a deadline in the real adapter.
 */
export type GithubUser = { id: string; login: string };

export type GithubProvider = {
  readonly id: string;
  /** Exchanges an OAuth code and its PKCE verifier (ADR-134) for the signed-in user. */
  exchangeCode(input: { code: string; codeVerifier: string }): Promise<GithubUser>;
};

export type GithubRepository = {
  /** "owner/name", the identifier every other call takes. */
  fullName: string;
  description: string;
  isPrivate: boolean;
  defaultBranch: string;
};

export type GithubEntry = { path: string; kind: "file" | "dir"; size: number };

export type GithubFile = { path: string; content: string; size: number; isTruncated: boolean };

export type GithubItemState = "open" | "closed";

export type GithubIssue = {
  number: number;
  title: string;
  body: string;
  state: GithubItemState;
  author: string;
  updatedAt: string;
};

export type GithubPullRequest = GithubIssue & {
  head: string;
  /** Commit the head branch points at; a merge names it, so new commits need a new approval. */
  headSha: string;
  base: string;
  isDraft: boolean;
  isMerged: boolean;
};

export type GithubCheckRun = {
  name: string;
  status: "queued" | "in_progress" | "completed";
  /** Null until the run completes. */
  conclusion: "success" | "failure" | "cancelled" | "skipped" | "timed_out" | null;
  completedAt: string | null;
};

/** One file a pull request changes; `patch` is GitHub's unified diff, null when too large or binary. */
export type GithubChangedFile = {
  path: string;
  status: "added" | "modified" | "removed" | "renamed";
  additions: number;
  deletions: number;
  patch: string | null;
};

export type RepositoryRef = { token: string; repository: string };

export type GithubApi = {
  readonly id: string;
  listRepositories(token: string): Promise<GithubRepository[]>;
  /** Entries directly under `path` ("" is the root) at `ref` (default branch when absent). */
  listEntries(
    input: RepositoryRef & { path: string; ref?: string | undefined },
  ): Promise<GithubEntry[]>;
  readFile(input: RepositoryRef & { path: string; ref?: string | undefined }): Promise<GithubFile>;
  listIssues(input: RepositoryRef & { state: GithubItemState }): Promise<GithubIssue[]>;
  listPullRequests(input: RepositoryRef & { state: GithubItemState }): Promise<GithubPullRequest[]>;
  /** Files the pull request changes (GitHub's first 100), "not_found" for an unknown number. */
  listPullRequestFiles(input: RepositoryRef & { number: number }): Promise<GithubChangedFile[]>;
  listCheckRuns(input: RepositoryRef & { ref: string }): Promise<GithubCheckRun[]>;
  createIssue(input: RepositoryRef & { title: string; body: string }): Promise<{ number: number }>;
  createBranch(input: RepositoryRef & { name: string; fromRef: string }): Promise<{ name: string }>;
  createPullRequest(
    input: RepositoryRef & { title: string; body: string; head: string; base: string },
  ): Promise<{ number: number }>;
  /** Fails with "conflict" when the head is no longer `headSha` (GitHub's merge `sha` precondition). */
  mergePullRequest(
    input: RepositoryRef & { number: number; headSha: string },
  ): Promise<{ isMerged: true }>;
  deleteBranch(input: RepositoryRef & { name: string }): Promise<void>;
};
