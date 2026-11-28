/** GitHub contract: only what sign-in and the engineering assistant need. */
export type GithubUser = { id: string; login: string };
export type GithubIssue = { number: number; title: string; state: "open" | "closed" };

export type GithubProvider = {
  readonly id: string;
  /** Exchanges an OAuth code for the signed-in user. */
  exchangeCode(code: string): Promise<GithubUser>;
  listIssues(repository: string): Promise<GithubIssue[]>;
};
