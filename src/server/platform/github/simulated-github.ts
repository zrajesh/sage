/**
 * Simulated GitHub: synthetic users and issues. Codes of the form "code-<login>" sign in that
 * synthetic user; any other code is rejected.
 * Public: createSimulatedGithub().
 */
import { ProviderError } from "../errors";
import type { GithubIssue, GithubProvider, GithubUser } from "./types";

const USERS: GithubUser[] = [
  { id: "1001", login: "sim-owner" },
  { id: "1002", login: "sim-stranger" },
];

const ISSUES: GithubIssue[] = [
  { number: 1, title: "Synthetic issue one", state: "open" },
  { number: 2, title: "Synthetic issue two", state: "closed" },
];

export function createSimulatedGithub(): GithubProvider {
  return {
    id: "simulated-github",
    exchangeCode: (code) => {
      const user = USERS.find(({ login }) => `code-${login}` === code);
      return user
        ? Promise.resolve(user)
        : Promise.reject(new ProviderError("invalid_code", "Unknown authorization code", false));
    },
    listIssues: () => Promise.resolve(ISSUES),
  };
}
